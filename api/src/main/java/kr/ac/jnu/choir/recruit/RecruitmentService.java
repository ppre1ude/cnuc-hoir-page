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
import kr.ac.jnu.choir.member.Member;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

// 입단 모집을 다룹니다. 초안은 운영진에게만 보이고, 게시한 모집 가운데 하나가 "지금의 모집"으로 공개 화면에 나옵니다.
@Service
public class RecruitmentService {
    private static final String COLUMNS = "id,title,opens_at,closes_at,intro,privacy_notice,questions,first_pass_notice,"
            + "accept_notice,reject_notice,published,results_published_at";
    private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final Clock clock;

    public RecruitmentService(JdbcTemplate jdbc, ObjectMapper mapper, Clock clock) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<Recruitment> list() {
        return jdbc.query("SELECT " + COLUMNS + " FROM recruitment ORDER BY opens_at DESC, id DESC", this::recruitment);
    }

    @Transactional(readOnly = true)
    public Recruitment get(long id) {
        List<Recruitment> rows = jdbc.query("SELECT " + COLUMNS + " FROM recruitment WHERE id = ?", this::recruitment, id);
        if (rows.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "RECRUITMENT_NOT_FOUND", "모집을 찾을 수 없습니다.");
        return rows.getFirst();
    }

    // 게시된 모집 가운데 접수 중인 것, 없으면 가장 가까운 예정, 없으면 가장 최근에 마감한 것입니다.
    @Transactional(readOnly = true)
    public Optional<Recruitment> current() {
        Instant now = clock.instant();
        List<Recruitment> published = jdbc.query("SELECT " + COLUMNS + " FROM recruitment WHERE published", this::recruitment);
        return pick(published, now, RecruitState.OPEN, Comparator.comparing(Recruitment::opensAt))
                .or(() -> pick(published, now, RecruitState.UPCOMING, Comparator.comparing(Recruitment::opensAt).reversed()))
                .or(() -> pick(published, now, RecruitState.CLOSED, Comparator.comparing(Recruitment::closesAt)));
    }

    private static Optional<Recruitment> pick(List<Recruitment> items, Instant now, RecruitState state, Comparator<Recruitment> order) {
        return items.stream().filter((item) -> item.state(now) == state).max(order);
    }

    @Transactional
    public Recruitment create(Draft draft, Member actor) {
        checkPeriod(draft);
        Timestamp now = Timestamp.from(clock.instant());
        Long id = jdbc.queryForObject("INSERT INTO recruitment (title,opens_at,closes_at,intro,privacy_notice,questions,first_pass_notice,"
                + "accept_notice,reject_notice,published,created_by_member_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id",
                Long.class, draft.title().strip(), Timestamp.from(draft.opensAt()), Timestamp.from(draft.closesAt()), draft.intro(),
                draft.privacyNotice(), mapper.writeValueAsString(strip(draft.questions())), draft.firstPassNotice(), draft.acceptNotice(),
                draft.rejectNotice(), draft.published(), actor.getId(), now, now);
        return get(id);
    }

    // 지원서가 하나라도 들어온 뒤에는 질문을 바꾸지 못합니다. 답을 질문 순서로 저장하므로 질문이 바뀌면 답이 어긋납니다.
    @Transactional
    public Recruitment update(long id, Draft draft) {
        checkPeriod(draft);
        Recruitment saved = locked(id);
        List<String> questions = strip(draft.questions());
        if (!questions.equals(saved.questions()) && applicationCount(id) > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "QUESTIONS_LOCKED", "지원서가 들어온 뒤에는 질문을 바꿀 수 없습니다.");
        }
        jdbc.update("UPDATE recruitment SET title = ?, opens_at = ?, closes_at = ?, intro = ?, privacy_notice = ?, questions = ?, "
                + "first_pass_notice = ?, accept_notice = ?, reject_notice = ?, published = ?, updated_at = ? WHERE id = ?",
                draft.title().strip(), Timestamp.from(draft.opensAt()), Timestamp.from(draft.closesAt()), draft.intro(), draft.privacyNotice(),
                mapper.writeValueAsString(questions), draft.firstPassNotice(), draft.acceptNotice(), draft.rejectNotice(), draft.published(),
                Timestamp.from(clock.instant()), id);
        return get(id);
    }

    @Transactional
    public void delete(long id) {
        locked(id);
        if (applicationCount(id) > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "RECRUITMENT_HAS_APPLICATIONS", "지원서가 남아 있어 삭제할 수 없습니다. 지원서를 먼저 지워 주세요.");
        }
        jdbc.update("DELETE FROM recruitment WHERE id = ?", id);
    }

    @Transactional(readOnly = true)
    public long applicationCount(long id) {
        Long count = jdbc.queryForObject("SELECT COUNT(*) FROM recruit_application WHERE recruitment_id = ?", Long.class, id);
        return count == null ? 0 : count;
    }

    // 같은 모집을 고치는 요청과 지원서를 내는 요청이 엇갈리지 않게 모집 행을 잠급니다.
    public Recruitment locked(long id) {
        List<Recruitment> rows = jdbc.query("SELECT " + COLUMNS + " FROM recruitment WHERE id = ? FOR UPDATE", this::recruitment, id);
        if (rows.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "RECRUITMENT_NOT_FOUND", "모집을 찾을 수 없습니다.");
        return rows.getFirst();
    }

    private static void checkPeriod(Draft draft) {
        if (!draft.opensAt().isBefore(draft.closesAt())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_RECRUITMENT_PERIOD", "접수 시작과 마감 시각을 확인해 주세요.");
        }
    }

    private static List<String> strip(List<String> values) {
        return values.stream().map(String::strip).toList();
    }

    private Recruitment recruitment(ResultSet rs, int row) throws SQLException {
        Timestamp results = rs.getTimestamp("results_published_at");
        return new Recruitment(rs.getLong("id"), rs.getString("title"), rs.getTimestamp("opens_at").toInstant(),
                rs.getTimestamp("closes_at").toInstant(), rs.getString("intro"), rs.getString("privacy_notice"),
                mapper.readValue(rs.getString("questions"), STRINGS), rs.getString("first_pass_notice"), rs.getString("accept_notice"),
                rs.getString("reject_notice"), rs.getBoolean("published"), results == null ? null : results.toInstant());
    }

    public record Recruitment(long id, String title, Instant opensAt, Instant closesAt, String intro, String privacyNotice,
            List<String> questions, String firstPassNotice, String acceptNotice, String rejectNotice, boolean published,
            Instant resultsPublishedAt) {
        public RecruitState state(Instant now) {
            if (now.isBefore(opensAt)) return RecruitState.UPCOMING;
            return now.isBefore(closesAt) ? RecruitState.OPEN : RecruitState.CLOSED;
        }

        // 발표된 상태에 맞는 안내문입니다. 접수 완료에는 안내문이 없습니다.
        public String noticeFor(ApplicationStatus status) {
            return switch (status) {
                case FIRST_PASSED -> firstPassNotice;
                case ACCEPTED -> acceptNotice;
                case REJECTED -> rejectNotice;
                case SUBMITTED -> "";
            };
        }
    }

    public record Draft(String title, Instant opensAt, Instant closesAt, String intro, String privacyNotice, List<String> questions,
            String firstPassNotice, String acceptNotice, String rejectNotice, boolean published) {}
}
