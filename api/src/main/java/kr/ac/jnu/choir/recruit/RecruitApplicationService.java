package kr.ac.jnu.choir.recruit;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.recruit.RecruitApplicants.Applicant;
import kr.ac.jnu.choir.recruit.RecruitmentService.Recruitment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

// 지원서를 다룹니다. 지원자는 접수 중에만 내고 고치고 취소하며, 운영진이 정한 상태는 "결과 발표" 뒤에만 지원자에게 보입니다.
@Service
public class RecruitApplicationService {
    private static final String COLUMNS = "id,name,email,phone,answers,status,published_status,submitted_at,updated_at";
    private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};
    private final JdbcTemplate jdbc;
    private final RecruitmentService recruitments;
    private final ObjectMapper mapper;
    private final Clock clock;

    public RecruitApplicationService(JdbcTemplate jdbc, RecruitmentService recruitments, ObjectMapper mapper, Clock clock) {
        this.jdbc = jdbc;
        this.recruitments = recruitments;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Optional<Application> mine(Applicant applicant, long recruitmentId) {
        return jdbc.query("SELECT " + COLUMNS + " FROM recruit_application WHERE recruitment_id = ? AND google_subject = ?",
                this::application, recruitmentId, applicant.subject()).stream().findFirst();
    }

    // 처음이면 내고, 이미 냈으면 고칩니다. 폼이 보여 준 모집이 지금 접수 중일 때만 됩니다.
    // 저장에 쓴 모집을 함께 돌려줍니다. 부른 쪽이 지금의 모집을 다시 찾으면 그사이 내려간 모집 때문에 저장된 지원서의 답이 실패합니다.
    @Transactional
    public Submitted submit(Applicant applicant, long recruitmentId, String name, String phone, List<String> questions,
            List<String> answers, boolean consent) {
        Recruitment recruitment = openRecruitment(recruitmentId);
        // 지원서가 아직 없으면 운영진이 질문을 바꿀 수 있습니다. 지원자가 폼을 연 뒤 질문이 바뀌었으면 그 폼으로 쓴 답은
        // 다른 질문 아래에 붙으므로, 폼이 보여 준 질문이 지금의 질문과 같을 때만 받습니다.
        if (!recruitment.questions().equals(questions)) {
            throw new ApiException(HttpStatus.CONFLICT, "QUESTIONS_CHANGED",
                    "질문이 바뀌었습니다. 쓴 답을 복사해 둔 뒤 페이지를 새로 고쳐 다시 작성해 주세요.");
        }
        List<String> stripped = answers.stream().map(String::strip).toList();
        if (!consent || stripped.size() != recruitment.questions().size() || stripped.stream().anyMatch(String::isEmpty)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_APPLICATION",
                    "지원서를 확인해 주세요. 모든 질문에 답하고 개인정보 수집에 동의해야 낼 수 있습니다.");
        }
        Timestamp now = Timestamp.from(clock.instant());
        // 결과가 이미 발표된 지원서는 고치지 않습니다(접수 중에 미리 발표한 드문 경우).
        int changed = jdbc.update("INSERT INTO recruit_application (recruitment_id,google_subject,email,name,phone,answers,status,"
                + "published_status,submitted_at,updated_at) VALUES (?,?,?,?,?,?,'SUBMITTED','SUBMITTED',?,?) "
                + "ON CONFLICT (recruitment_id, google_subject) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, "
                + "phone = EXCLUDED.phone, answers = EXCLUDED.answers, updated_at = EXCLUDED.updated_at "
                + "WHERE recruit_application.published_status = 'SUBMITTED'",
                recruitment.id(), applicant.subject(), applicant.email(), name.strip(), phone.strip(),
                mapper.writeValueAsString(stripped), now, now);
        if (changed == 0) throw new ApiException(HttpStatus.CONFLICT, "APPLICATION_DECIDED", "결과가 발표된 지원서는 고칠 수 없습니다.");
        return new Submitted(mine(applicant, recruitment.id()).orElseThrow(), recruitment);
    }

    @Transactional
    public void withdraw(Applicant applicant, long recruitmentId) {
        Recruitment recruitment = openRecruitment(recruitmentId);
        // 결과가 이미 발표된 지원서는 취소하지 못합니다. 취소한 뒤 다시 내면 발표된 결과가 사라지기 때문입니다.
        int deleted = jdbc.update("DELETE FROM recruit_application WHERE recruitment_id = ? AND google_subject = ? "
                + "AND published_status = 'SUBMITTED'", recruitment.id(), applicant.subject());
        if (deleted > 0) return;
        if (mine(applicant, recruitment.id()).isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, "APPLICATION_DECIDED", "결과가 발표된 지원서는 취소할 수 없습니다.");
        }
        throw notFound();
    }

    // 요청은 폼이 보여 준 모집의 번호를 들고 옵니다. 그 모집이 지금 접수 중인 모집일 때만 받습니다.
    // 폼을 연 뒤 모집이 바뀌었으면 질문이 같아도 안내문과 개인정보 안내가 다를 수 있어, 새 모집으로 돌려 받지 않고 거절합니다.
    // 모집 행을 잠가, 운영진이 마감 시각이나 질문을 고치는 요청과 엇갈리지 않게 합니다.
    private Recruitment openRecruitment(long recruitmentId) {
        Recruitment recruitment = recruitments.current().map((current) -> recruitments.locked(current.id())).orElse(null);
        if (recruitment == null || !recruitment.published() || recruitment.state(clock.instant()) != RecruitState.OPEN) {
            throw new ApiException(HttpStatus.CONFLICT, "RECRUITMENT_NOT_OPEN", "지금은 지원서를 받는 기간이 아닙니다.");
        }
        if (recruitment.id() != recruitmentId) {
            throw new ApiException(HttpStatus.CONFLICT, "RECRUITMENT_CHANGED",
                    "모집이 바뀌었습니다. 쓰던 답이 있으면 복사해 둔 뒤 페이지를 새로 고쳐 주세요.");
        }
        return recruitment;
    }

    @Transactional(readOnly = true)
    public List<Application> list(long recruitmentId) {
        recruitments.get(recruitmentId);
        return jdbc.query("SELECT " + COLUMNS + " FROM recruit_application WHERE recruitment_id = ? ORDER BY submitted_at, id",
                this::application, recruitmentId);
    }

    // 운영진이 정해 두는 상태입니다. "결과 발표"를 누르기 전에는 지원자에게 보이지 않습니다.
    // 발표와 같은 모집 행을 잠급니다. 잠그지 않으면 발표가 상태를 견준 직후에 바뀐 상태가 아무도 확인하지 않은 채 함께 나갑니다.
    @Transactional
    public void decide(long recruitmentId, long applicationId, ApplicationStatus status) {
        recruitments.locked(recruitmentId);
        int changed = jdbc.update("UPDATE recruit_application SET status = ? WHERE id = ? AND recruitment_id = ?",
                status.name(), applicationId, recruitmentId);
        if (changed == 0) throw notFound();
    }

    // reviewed는 운영진이 화면에서 본 지원서와 상태입니다. 지금 저장된 것과 하나라도 다르면 아무것도 발표하지 않습니다.
    // 발표는 정해 둔 상태를 모두 내보내므로, 견주지 않으면 다른 운영진이 방금 바꿔 이 운영진이 보지 못한 상태까지 지원자에게 보입니다.
    @Transactional
    public void publishResults(long recruitmentId, List<Reviewed> reviewed) {
        recruitments.locked(recruitmentId);
        List<Reviewed> stored = jdbc.query("SELECT id,status FROM recruit_application WHERE recruitment_id = ? ORDER BY id",
                (rs, row) -> new Reviewed(rs.getLong(1), ApplicationStatus.valueOf(rs.getString(2))), recruitmentId);
        if (!stored.equals(reviewed.stream().sorted(Comparator.comparingLong(Reviewed::id)).toList())) {
            throw new ApiException(HttpStatus.CONFLICT, "APPLICATIONS_CHANGED",
                    "그사이 지원서나 상태가 바뀌었습니다. 목록을 다시 확인한 뒤 발표해 주세요.");
        }
        jdbc.update("UPDATE recruit_application SET published_status = status WHERE recruitment_id = ?", recruitmentId);
        jdbc.update("UPDATE recruitment SET results_published_at = ? WHERE id = ?", Timestamp.from(clock.instant()), recruitmentId);
    }

    // 발표와 같은 모집 행을 잠급니다. 지원서를 쓰는 길은 모두 이 행을 먼저 잡으므로, 발표가 목록을 견준 뒤에 목록이 달라지지 않습니다.
    @Transactional
    public void delete(long recruitmentId, long applicationId) {
        recruitments.locked(recruitmentId);
        if (jdbc.update("DELETE FROM recruit_application WHERE id = ? AND recruitment_id = ?", applicationId, recruitmentId) == 0) {
            throw notFound();
        }
    }

    // 접수 중에 한꺼번에 지우는 실수를 막으려고 마감한 모집에서만 됩니다.
    @Transactional
    public void deleteAll(long recruitmentId) {
        Recruitment recruitment = recruitments.locked(recruitmentId);
        if (recruitment.state(clock.instant()) != RecruitState.CLOSED) {
            throw new ApiException(HttpStatus.CONFLICT, "RECRUITMENT_NOT_CLOSED", "마감한 모집의 지원서만 한꺼번에 지울 수 있습니다.");
        }
        jdbc.update("DELETE FROM recruit_application WHERE recruitment_id = ?", recruitmentId);
    }

    private Application application(ResultSet rs, int row) throws SQLException {
        return new Application(rs.getLong("id"), rs.getString("name"), rs.getString("email"), rs.getString("phone"),
                mapper.readValue(rs.getString("answers"), STRINGS), ApplicationStatus.valueOf(rs.getString("status")),
                ApplicationStatus.valueOf(rs.getString("published_status")), rs.getTimestamp("submitted_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant());
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "APPLICATION_NOT_FOUND", "지원서를 찾을 수 없습니다.");
    }

    public record Application(Long id, String name, String email, String phone, List<String> answers, ApplicationStatus status,
            ApplicationStatus publishedStatus, Instant submittedAt, Instant updatedAt) {}
    public record Submitted(Application application, Recruitment recruitment) {}
    public record Reviewed(long id, ApplicationStatus status) {}
}
