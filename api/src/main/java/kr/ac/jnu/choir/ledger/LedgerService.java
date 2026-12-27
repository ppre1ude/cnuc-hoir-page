package kr.ac.jnu.choir.ledger;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Year;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.List;
import java.util.TreeSet;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.member.Member;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

// 회비 사용 내역입니다. 줄을 쓰고 고치고 지울 때마다 기록을 한 줄 남기고, 지운 줄은 목록에 남긴 채 합계에서만 뺍니다.
@Service
public class LedgerService {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    // 해를 잘못 친 날짜가 해 목록을 어지럽히지 않게 2000년부터 내년까지만 받습니다.
    private static final int FIRST_YEAR = 2000;
    // 판(version)은 줄에 직접 둡니다. 줄을 잠그고 기다린 뒤 다시 읽히는 것은 그 줄뿐이라, 다른 표를 세어 판으로 삼으면
    // 방금 끝난 다른 사람의 변경을 놓칩니다.
    private static final String COLUMNS = "e.id,e.occurred_on,e.kind,e.title,e.amount,e.memo,e.deleted_at IS NOT NULL,"
            + "EXISTS (SELECT 1 FROM ledger_entry_log l WHERE l.entry_id = e.id AND l.action = 'UPDATE'),e.version";
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public LedgerService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    // 잔액은 모든 해의 합이고, 수입과 지출 합계와 줄 목록은 고른 해의 것입니다. 해를 고르지 않으면 한국 시간의 올해입니다.
    // ponytail: 한 해의 줄을 모두 보냅니다. 한 해에 수백 줄을 넘기면 달마다 나눠 받습니다.
    // 문장 셋이 같은 순간의 장부를 읽게 합니다. 기본 격리 수준에서는 문장마다 따로 읽어, 읽는 사이에 들어온 줄이
    // 목록과 수입 합계에는 있고 잔액에는 없는 응답이 나갑니다.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Ledger year(Integer requested) {
        int thisYear = thisYear();
        int year = requested == null ? thisYear : requested;
        if (year < FIRST_YEAR || year > thisYear + 1) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LEDGER_YEAR", "볼 수 없는 해입니다.");
        }
        Long balance = jdbc.queryForObject("SELECT COALESCE(SUM(CASE WHEN kind = 'INCOME' THEN amount ELSE -amount END), 0) "
                + "FROM ledger_entry WHERE deleted_at IS NULL", Long.class);
        TreeSet<Integer> years = new TreeSet<>(Comparator.reverseOrder());
        years.add(thisYear);
        years.add(year);
        years.addAll(jdbc.queryForList("SELECT DISTINCT CAST(EXTRACT(YEAR FROM occurred_on) AS INTEGER) FROM ledger_entry", Integer.class));
        List<Entry> entries = jdbc.query("SELECT " + COLUMNS + " FROM ledger_entry e WHERE e.occurred_on >= ? AND e.occurred_on < ? "
                + "ORDER BY e.occurred_on DESC, e.id DESC", LedgerService::entry, LocalDate.of(year, 1, 1), LocalDate.of(year + 1, 1, 1));
        long income = 0;
        long expense = 0;
        for (Entry entry : entries) {
            if (entry.deleted()) continue;
            if (entry.kind() == Kind.INCOME) income += entry.amount();
            else expense += entry.amount();
        }
        return new Ledger(balance == null ? 0 : balance, List.copyOf(years), year, income, expense, entries);
    }

    // 일이 일어난 순서대로 나옵니다. 값은 그 일이 끝난 뒤의 모습이라 바로 앞 줄과 견주면 바뀐 곳이 보입니다.
    @Transactional(readOnly = true)
    public List<Log> history(long id) {
        List<Log> logs = jdbc.query("SELECT l.action,l.occurred_on,l.kind,l.title,l.amount,l.memo,l.reason,m.name,l.created_at "
                + "FROM ledger_entry_log l JOIN member m ON m.id = l.actor_member_id WHERE l.entry_id = ? ORDER BY l.id",
                (rs, row) -> new Log(rs.getString(1), rs.getObject(2, LocalDate.class), Kind.valueOf(rs.getString(3)), rs.getString(4),
                        rs.getLong(5), rs.getString(6), rs.getString(7), rs.getString(8), rs.getTimestamp(9).toInstant()), id);
        if (logs.isEmpty()) throw notFound();
        return logs;
    }

    @Transactional
    public Entry create(LocalDate occurredOn, Kind kind, String title, long amount, String memo, Member actor) {
        check(occurredOn);
        Timestamp now = Timestamp.from(clock.instant());
        Long id = jdbc.queryForObject("INSERT INTO ledger_entry (occurred_on,kind,title,amount,memo,created_by_member_id,created_at,updated_at) "
                + "VALUES (?,?,?,?,?,?,?,?) RETURNING id", Long.class, occurredOn, kind.name(), title.strip(), amount, memo.strip(),
                actor.getId(), now, now);
        log(id, "CREATE", null, actor, now);
        return locked(id);
    }

    @Transactional
    public Entry update(long id, LocalDate occurredOn, Kind kind, String title, long amount, String memo, String reason, int version,
            Member actor) {
        check(occurredOn);
        Entry current = editable(id, version);
        // 해를 옮기면 그 줄이 원래 해의 표와 합계에서 표시 없이 빠집니다. 지우고 새로 적게 해서 원래 해에 삭제됨 줄이 남게 합니다.
        if (current.occurredOn().getYear() != occurredOn.getYear()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "LEDGER_YEAR_CHANGED",
                    "다른 해의 날짜로는 고칠 수 없습니다. 이 내역을 지우고 그 해의 날짜로 새로 적어 주세요.");
        }
        if (current.occurredOn().equals(occurredOn) && current.kind() == kind && current.title().equals(title.strip())
                && current.amount() == amount && current.memo().equals(memo.strip())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "LEDGER_ENTRY_UNCHANGED", "바뀐 내용이 없습니다.");
        }
        Timestamp now = Timestamp.from(clock.instant());
        jdbc.update("UPDATE ledger_entry SET occurred_on = ?, kind = ?, title = ?, amount = ?, memo = ?, updated_at = ?, version = version + 1 WHERE id = ?",
                occurredOn, kind.name(), title.strip(), amount, memo.strip(), now, id);
        log(id, "UPDATE", reason.strip(), actor, now);
        return locked(id);
    }

    @Transactional
    public void delete(long id, String reason, int version, Member actor) {
        editable(id, version);
        Timestamp now = Timestamp.from(clock.instant());
        jdbc.update("UPDATE ledger_entry SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ?", now, now, id);
        log(id, "DELETE", reason.strip(), actor, now);
    }

    // 줄을 잠그고 읽습니다. 두 사람이 같은 줄을 동시에 고치거나 지워도 기록이 순서대로 남습니다.
    private Entry locked(long id) {
        List<Entry> rows = jdbc.query("SELECT " + COLUMNS + " FROM ledger_entry e WHERE e.id = ? FOR UPDATE OF e", LedgerService::entry, id);
        if (rows.isEmpty()) throw notFound();
        return rows.getFirst();
    }

    // 지운 줄은 다시 바꿀 수 없습니다. 화면이 본 판이 지금의 판과 다르면 그사이 다른 사람이 바꾼 것입니다.
    // 그대로 받으면 낡은 화면의 값이 방금 고친 값을 조용히 되돌리므로 받지 않습니다.
    private Entry editable(long id, int version) {
        Entry entry = locked(id);
        if (entry.deleted()) throw new ApiException(HttpStatus.CONFLICT, "LEDGER_ENTRY_DELETED", "이미 지운 내역입니다.");
        if (entry.version() != version) {
            throw new ApiException(HttpStatus.CONFLICT, "LEDGER_ENTRY_CHANGED",
                    "그사이 다른 사람이 이 내역을 바꿨습니다. 바뀐 내용을 확인한 뒤 다시 해 주세요.");
        }
        return entry;
    }

    // 지금 줄의 값을 그대로 기록에 옮깁니다.
    private void log(long id, String action, String reason, Member actor, Timestamp now) {
        jdbc.update("INSERT INTO ledger_entry_log (entry_id,action,occurred_on,kind,title,amount,memo,reason,actor_member_id,created_at) "
                + "SELECT id,?,occurred_on,kind,title,amount,memo,?,?,? FROM ledger_entry WHERE id = ?", action, reason, actor.getId(), now, id);
    }

    private void check(LocalDate occurredOn) {
        if (occurredOn.getYear() < FIRST_YEAR || occurredOn.getYear() > thisYear() + 1) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_LEDGER_DATE", "날짜를 확인해 주세요.");
        }
    }

    private int thisYear() {
        return Year.now(clock.withZone(SEOUL)).getValue();
    }

    private static Entry entry(ResultSet rs, int row) throws SQLException {
        return new Entry(rs.getLong(1), rs.getObject(2, LocalDate.class), Kind.valueOf(rs.getString(3)), rs.getString(4), rs.getLong(5),
                rs.getString(6), rs.getBoolean(7), rs.getBoolean(8), rs.getInt(9));
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "LEDGER_ENTRY_NOT_FOUND", "내역을 찾을 수 없습니다.");
    }

    public enum Kind { INCOME, EXPENSE }
    // version은 화면이 이 줄을 본 판입니다. 고치거나 지울 때 돌려보내, 그사이 다른 사람이 바꿨는지 가립니다.
    public record Entry(long id, LocalDate occurredOn, Kind kind, String title, long amount, String memo, boolean deleted, boolean edited,
            int version) {}
    public record Ledger(long balance, List<Integer> years, int year, long income, long expense, List<Entry> entries) {}
    public record Log(String action, LocalDate occurredOn, Kind kind, String title, long amount, String memo, String reason, String actor,
            Instant at) {}
}
