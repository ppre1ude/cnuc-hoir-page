package kr.ac.jnu.choir.faq;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.member.Member;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// 공개 "자주 묻는 질문"을 다룹니다. 게시한 질문만 로그인 없이 보이고, 초안은 운영진 화면에만 나옵니다.
@Service
public class FaqService {
    private static final String ADMIN_COLUMNS = "f.id,f.question,f.answer,f.published,f.updated_at,m.name";
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public FaqService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<PublicFaq> published() {
        return jdbc.query("SELECT id,question,answer FROM faq WHERE published ORDER BY sort_order,id",
                (rs, row) -> new PublicFaq(rs.getLong(1), rs.getString(2), rs.getString(3)));
    }

    @Transactional(readOnly = true)
    public List<AdminFaq> all() {
        return jdbc.query("SELECT " + ADMIN_COLUMNS + " FROM faq f JOIN member m ON m.id = f.updated_by_member_id "
                + "ORDER BY f.sort_order,f.id", FaqService::adminFaq);
    }

    @Transactional(readOnly = true)
    public AdminFaq get(long id) {
        List<AdminFaq> rows = jdbc.query("SELECT " + ADMIN_COLUMNS + " FROM faq f JOIN member m ON m.id = f.updated_by_member_id "
                + "WHERE f.id = ?", FaqService::adminFaq, id);
        if (rows.isEmpty()) throw notFound();
        return rows.getFirst();
    }

    // 새 질문은 맨 아래에 붙습니다.
    @Transactional
    public AdminFaq create(String question, String answer, boolean published, Member actor) {
        Timestamp now = Timestamp.from(clock.instant());
        Long id = jdbc.queryForObject("INSERT INTO faq (question,answer,published,sort_order,updated_by_member_id,created_at,updated_at) "
                + "VALUES (?,?,?,(SELECT COALESCE(MAX(sort_order), 0) + 1 FROM faq),?,?,?) RETURNING id", Long.class,
                question.strip(), answer.strip(), published, actor.getId(), now, now);
        return get(id);
    }

    @Transactional
    public AdminFaq update(long id, String question, String answer, boolean published, Member actor) {
        int changed = jdbc.update("UPDATE faq SET question = ?, answer = ?, published = ?, updated_by_member_id = ?, updated_at = ? WHERE id = ?",
                question.strip(), answer.strip(), published, actor.getId(), Timestamp.from(clock.instant()), id);
        if (changed == 0) throw notFound();
        return get(id);
    }

    @Transactional
    public void delete(long id) {
        if (jdbc.update("DELETE FROM faq WHERE id = ?", id) == 0) throw notFound();
    }

    // 보낸 번호가 지금 있는 질문과 정확히 같을 때만 순서를 바꿉니다. 그사이 다른 운영진이 더하거나 지웠으면 거절합니다.
    @Transactional
    public void reorder(List<Long> ids) {
        List<Long> current = jdbc.queryForList("SELECT id FROM faq ORDER BY id FOR UPDATE", Long.class);
        if (ids.size() != current.size() || !new HashSet<>(ids).equals(new HashSet<>(current))) {
            throw new ApiException(HttpStatus.CONFLICT, "FAQ_ORDER_CHANGED", "질문 목록이 바뀌었습니다. 새로 고친 뒤 다시 시도해 주세요.");
        }
        for (int index = 0; index < ids.size(); index++) {
            jdbc.update("UPDATE faq SET sort_order = ? WHERE id = ?", index + 1, ids.get(index));
        }
    }

    private static AdminFaq adminFaq(java.sql.ResultSet rs, int row) throws java.sql.SQLException {
        return new AdminFaq(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4),
                rs.getTimestamp(5).toInstant(), rs.getString(6));
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "FAQ_NOT_FOUND", "질문을 찾을 수 없습니다.");
    }

    public record PublicFaq(Long id, String question, String answer) {}
    public record AdminFaq(Long id, String question, String answer, boolean published, Instant updatedAt, String updatedBy) {}
}
