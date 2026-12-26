package kr.ac.jnu.choir.attendance;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import kr.ac.jnu.choir.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// 기간 안의 전체연습(정기연습, 비정기연습)에서 단원별 출석, 지각, 미출석을 셉니다.
// 단원 화면과 운영진 화면이 같은 SQL을 써서 숫자가 어긋나지 않습니다.
@Service
public class AttendanceSummaryService {
    static final Duration MAX_PERIOD = Duration.ofDays(732);
    // 한 단원, 한 연습의 상태는 CheckInService.resolve와 같은 규칙입니다.
    // 기록이 있으면 그 상태, 없으면 그 단원이 든 가장 최근 출석 창이 닫혔거나 연습이 끝났을 때 미출석입니다.
    // 출석 창을 연 적이 없는 연습과 기록 없이 취소된 연습은 세지 않습니다.
    private static final String SUMMARY = """
            WITH counted AS (
                SELECT id, end_at, cancelled_at FROM event
                WHERE kind IN ('REGULAR_REHEARSAL', 'EXTRA_REHEARSAL') AND start_at >= ? AND start_at < ?
            ), latest AS (
                SELECT DISTINCT ON (sess.event_id, snap.member_id) sess.event_id, snap.member_id, sess.closed_at
                FROM attendance_eligibility_snapshot snap
                JOIN check_in_session sess ON sess.id = snap.check_in_session_id
                WHERE sess.event_id IN (SELECT id FROM counted)
                ORDER BY sess.event_id, snap.member_id, sess.id DESC
            ), resolved AS (
                SELECT a.member_id, a.status FROM attendance a WHERE a.event_id IN (SELECT id FROM counted)
                UNION ALL
                SELECT l.member_id, 'MISSED' FROM latest l JOIN counted c ON c.id = l.event_id
                WHERE c.cancelled_at IS NULL AND (l.closed_at IS NOT NULL OR c.end_at <= ?)
                  AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.event_id = l.event_id AND a.member_id = l.member_id)
            )
            SELECT m.id, m.name, m.part, m.cohort, m.member_type,
                COUNT(*) FILTER (WHERE r.status = 'CHECKED_IN') AS checked_in,
                COUNT(*) FILTER (WHERE r.status = 'LATE') AS late,
                COUNT(*) FILTER (WHERE r.status = 'MISSED') AS missed
            FROM member m LEFT JOIN resolved r ON r.member_id = m.id
            WHERE %s
            GROUP BY m.id, m.name, m.part, m.cohort, m.member_type
            ORDER BY m.name, m.id
            """;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public AttendanceSummaryService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Counts mine(long memberId, Instant from, Instant to) {
        List<MemberSummary> rows = query(from, to, "m.id = ?", memberId);
        if (rows.isEmpty()) return new Counts(0, 0, 0);
        MemberSummary row = rows.getFirst();
        return new Counts(row.checkedIn(), row.late(), row.missed());
    }

    // 승인된 활동 단원은 기록이 없어도 0으로 나옵니다. OB는 그 기간에 센 기록이 있을 때만 나옵니다.
    @Transactional(readOnly = true)
    public List<MemberSummary> everyone(Instant from, Instant to) {
        return query(from, to, "m.status = 'APPROVED' AND (m.member_type = 'ACTIVE' OR r.member_id IS NOT NULL)");
    }

    private List<MemberSummary> query(Instant from, Instant to, String scope, Object... scopeArgs) {
        if (from == null || to == null || !from.isBefore(to) || Duration.between(from, to).compareTo(MAX_PERIOD) > 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PERIOD", "기간을 확인해 주세요. 2년까지 볼 수 있습니다.");
        }
        // event 시각은 UTC 기준 TIMESTAMP라 UTC LocalDateTime으로 비교합니다(CheckInService.myList와 같음).
        List<Object> args = new ArrayList<>(List.of(utc(from), utc(to), utc(clock.instant())));
        args.addAll(List.of(scopeArgs));
        return jdbc.query(SUMMARY.formatted(scope), (rs, row) -> new MemberSummary(rs.getLong("id"), rs.getString("name"),
                rs.getString("part"), rs.getObject("cohort", Integer.class), rs.getString("member_type"),
                rs.getInt("checked_in"), rs.getInt("late"), rs.getInt("missed")), args.toArray());
    }

    private static LocalDateTime utc(Instant instant) {
        return LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    public record Counts(int checkedIn, int late, int missed) {}
    public record MemberSummary(Long memberId, String name, String part, Integer cohort, String memberType,
            int checkedIn, int late, int missed) {}
}
