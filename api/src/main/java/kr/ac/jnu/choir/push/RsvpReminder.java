package kr.ac.jnu.choir.push;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import kr.ac.jnu.choir.event.EventAccess;
import kr.ac.jnu.choir.event.EventKind;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.Part;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

// 일정 전날 저녁, 참석 대상인데 아직 답하지 않은 단원에게만 알립니다.
@Component
public class RsvpReminder {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    private final PushService push;
    private final PushDeviceRepository devices;
    private final PushSender sender;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public RsvpReminder(PushService push, PushDeviceRepository devices, PushSender sender, JdbcTemplate jdbc,
            Clock clock) {
        this.push = push;
        this.devices = devices;
        this.sender = sender;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    // 19시에 보냅니다. 배포나 재시작으로 그 시각을 놓치거나 저녁에 내일 일정을 새로 올려도 보내도록 21시 50분까지 다시 봅니다.
    @Scheduled(cron = "0 */10 19-21 * * *", zone = "Asia/Seoul")
    public void remind() {
        if (!push.enabled()) return;
        LocalDate tomorrow = LocalDate.now(clock.withZone(SEOUL)).plusDays(1);
        List<Due> due = due(tomorrow);
        if (due.isEmpty()) return;
        List<PushDevice> approved = devices.findAllOfApprovedMembers();
        for (Due event : due) {
            Set<Long> answered = new HashSet<>(jdbc.queryForList(
                    "SELECT member_id FROM event_rsvp WHERE event_id = ?", Long.class, event.id()));
            List<PushDevice> targets = approved.stream()
                    .filter(device -> event.targets(device.getMember()) && !answered.contains(device.getMember().getId()))
                    .toList();
            // 받을 사람을 다 고른 뒤에 적습니다. 그 전에 DB 오류가 나면 적히지 않아 10분 뒤에 다시 보냅니다.
            if (!claim(event, tomorrow)) continue;
            // 시간 변경 알림을 덮어쓰지 않도록 "event-"와 다른 tag를 씁니다.
            sender.broadcast(targets, "rsvp-" + event.id(), event.title() + " 참석 여부를 알려 주세요",
                    "내일 " + PushListener.when(event.startAt(), event.endAt()) + " 일정에 아직 응답하지 않았습니다.",
                    "/events/" + event.id());
        }
    }

    private List<Due> due(LocalDate day) {
        return jdbc.query("SELECT id, title, start_at, end_at, kind, part, ob_eligible, updated_at FROM event "
                + "WHERE cancelled_at IS NULL AND start_at >= ? AND start_at < ? "
                + "AND rsvp_reminded_for IS DISTINCT FROM ? ORDER BY start_at, id",
                (rs, row) -> new Due(rs.getLong("id"), rs.getString("title"),
                        rs.getObject("start_at", LocalDateTime.class).toInstant(ZoneOffset.UTC),
                        rs.getObject("end_at", LocalDateTime.class).toInstant(ZoneOffset.UTC),
                        EventKind.valueOf(rs.getString("kind")),
                        rs.getString("part") == null ? null : Part.valueOf(rs.getString("part")),
                        rs.getBoolean("ob_eligible"), rs.getObject("updated_at", LocalDateTime.class)),
                dayStart(day), dayStart(day.plusDays(1)), day);
    }

    // 보내기 직전에 보냈다고 적습니다. 배포 중 서버 두 대가 함께 떠 있어도 먼저 적은 쪽만 보냅니다.
    // 적은 뒤 서버가 꺼지면 그 알림은 빠집니다. 같은 알림이 두 번 가는 것보다 낫다고 봤습니다.
    // 고른 뒤에 운영진이 고치거나 취소한 일정은 옛 내용으로 보내지 않게 건너뜁니다. 적지 않으므로 다음 차례에 새 내용으로 다시 봅니다.
    private boolean claim(Due event, LocalDate day) {
        return jdbc.update("UPDATE event SET rsvp_reminded_for = ? WHERE id = ? AND cancelled_at IS NULL "
                + "AND updated_at = ? AND rsvp_reminded_for IS DISTINCT FROM ?",
                day, event.id(), event.updatedAt(), day) == 1;
    }

    private static LocalDateTime dayStart(LocalDate day) {
        return LocalDateTime.ofInstant(day.atStartOfDay(SEOUL).toInstant(), ZoneOffset.UTC);
    }

    private record Due(long id, String title, Instant startAt, Instant endAt, EventKind kind, Part part,
            boolean obEligible, LocalDateTime updatedAt) {
        boolean targets(Member member) {
            return EventAccess.target(member.getMemberType(), member.getPart(), kind, part, obEligible);
        }
    }
}
