package kr.ac.jnu.choir.supply;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.member.Member;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

// 동아리방 비품과 대여입니다. 빌리기 한 번은 한 개이고, 단원이 직접 빌리고 반납합니다.
// 수량을 세는 일은 모두 비품 줄을 잠근 뒤에 해서 동시에 눌러도 수량을 넘지 않습니다.
@Service
public class SupplyService {
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public SupplyService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    // 지우지 않은 비품과 아직 반납하지 않은 대여입니다. 지난 대여는 표에 남지만 보내지 않습니다.
    // 문장 둘이 같은 순간의 목록을 읽게 합니다. 기본 격리 수준에서는 문장마다 따로 읽어, 그 사이에 반납과 수량 변경이 끝나면
    // 반납한 대여가 열린 채 보이고 남은 수량이 0보다 작게 나갑니다.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Item> list(Member viewer) {
        Map<Long, List<Loan>> loans = new HashMap<>();
        jdbc.query("SELECT l.item_id,l.id,m.name,l.borrowed_at,l.member_id FROM supply_loan l JOIN member m ON m.id = l.member_id "
                + "WHERE l.returned_at IS NULL ORDER BY l.borrowed_at,l.id", rs -> {
                    loans.computeIfAbsent(rs.getLong(1), key -> new ArrayList<>()).add(new Loan(rs.getLong(2), rs.getString(3),
                            rs.getTimestamp(4).toInstant(), rs.getLong(5) == viewer.getId()));
                });
        return jdbc.query("SELECT id,name,note,quantity FROM supply_item WHERE archived_at IS NULL ORDER BY name,id", (rs, row) -> {
            List<Loan> open = loans.getOrDefault(rs.getLong(1), List.of());
            return new Item(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getInt(4) - open.size(), open);
        });
    }

    @Transactional
    public long borrow(long itemId, Member member) {
        int quantity = lockedQuantity(itemId);
        List<Long> borrowers = jdbc.queryForList("SELECT member_id FROM supply_loan WHERE item_id = ? AND returned_at IS NULL", Long.class, itemId);
        if (borrowers.contains(member.getId())) {
            throw new ApiException(HttpStatus.CONFLICT, "SUPPLY_ALREADY_BORROWED", "이미 빌린 비품입니다.");
        }
        if (borrowers.size() >= quantity) {
            throw new ApiException(HttpStatus.CONFLICT, "SUPPLY_UNAVAILABLE", "남은 수량이 없습니다.");
        }
        return jdbc.queryForObject("INSERT INTO supply_loan (item_id,member_id,borrowed_at) VALUES (?,?,?) RETURNING id", Long.class,
                itemId, member.getId(), Timestamp.from(clock.instant()));
    }

    // 빌린 본인이나 비품 담당만 반납합니다.
    @Transactional
    public void giveBack(long loanId, Member actor, boolean manager) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT member_id,returned_at FROM supply_loan WHERE id = ? FOR UPDATE", loanId);
        if (rows.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "LOAN_NOT_FOUND", "대여 기록을 찾을 수 없습니다.");
        if (!manager && ((Number) rows.getFirst().get("member_id")).longValue() != actor.getId()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "PERMISSION_REQUIRED", "본인이 빌린 비품만 반납할 수 있습니다.");
        }
        if (rows.getFirst().get("returned_at") != null) {
            throw new ApiException(HttpStatus.CONFLICT, "LOAN_ALREADY_RETURNED", "이미 반납한 비품입니다.");
        }
        jdbc.update("UPDATE supply_loan SET returned_at = ?, returned_by_member_id = ? WHERE id = ?", Timestamp.from(clock.instant()),
                actor.getId(), loanId);
    }

    @Transactional
    public Item create(String name, String note, int quantity, Member actor) {
        Timestamp now = Timestamp.from(clock.instant());
        Long id = jdbc.queryForObject("INSERT INTO supply_item (name,note,quantity,updated_by_member_id,created_at,updated_at) "
                + "VALUES (?,?,?,?,?,?) RETURNING id", Long.class, name.strip(), note.strip(), quantity, actor.getId(), now, now);
        return one(id, actor);
    }

    @Transactional
    public Item update(long id, String name, String note, int quantity, Member actor) {
        lockedQuantity(id);
        if (quantity < openLoans(id)) {
            throw new ApiException(HttpStatus.CONFLICT, "SUPPLY_QUANTITY_BELOW_LOANS", "빌려 간 수보다 적게 줄일 수 없습니다.");
        }
        jdbc.update("UPDATE supply_item SET name = ?, note = ?, quantity = ?, updated_by_member_id = ?, updated_at = ? WHERE id = ?",
                name.strip(), note.strip(), quantity, actor.getId(), Timestamp.from(clock.instant()), id);
        return one(id, actor);
    }

    // 대여 기록을 지키려고 줄을 지우지 않고 숨깁니다.
    @Transactional
    public void archive(long id, Member actor) {
        lockedQuantity(id);
        if (openLoans(id) > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "SUPPLY_ON_LOAN", "빌려 간 사람이 있어 지울 수 없습니다. 먼저 반납을 받아 주세요.");
        }
        Timestamp now = Timestamp.from(clock.instant());
        jdbc.update("UPDATE supply_item SET archived_at = ?, updated_by_member_id = ?, updated_at = ? WHERE id = ?", now, actor.getId(), now, id);
    }

    private int lockedQuantity(long id) {
        List<Integer> rows = jdbc.queryForList("SELECT quantity FROM supply_item WHERE id = ? AND archived_at IS NULL FOR UPDATE", Integer.class, id);
        if (rows.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "SUPPLY_NOT_FOUND", "비품을 찾을 수 없습니다.");
        return rows.getFirst();
    }

    private long openLoans(long id) {
        Long count = jdbc.queryForObject("SELECT COUNT(*) FROM supply_loan WHERE item_id = ? AND returned_at IS NULL", Long.class, id);
        return count == null ? 0 : count;
    }

    private Item one(long id, Member viewer) {
        return list(viewer).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    public record Loan(long id, String memberName, Instant borrowedAt, boolean mine) {}
    public record Item(long id, String name, String note, int quantity, int available, List<Loan> loans) {}
}
