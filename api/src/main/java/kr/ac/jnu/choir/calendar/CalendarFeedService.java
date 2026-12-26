package kr.ac.jnu.choir.calendar;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.event.Event;
import kr.ac.jnu.choir.event.EventAccess;
import kr.ac.jnu.choir.event.EventRepository;
import kr.ac.jnu.choir.member.AccountStatus;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// 단원의 캘린더 구독 주소를 다룹니다. 캘린더 앱은 로그인할 수 없어 주소 안의 열쇠가 곧 권한입니다.
@Service
public class CalendarFeedService {
    // 지난 일정을 조금 남겨 두고 한 해 앞까지 싣습니다.
    static final Duration PAST = Duration.ofDays(30);
    static final Duration AHEAD = Duration.ofDays(366);
    private static final String CALENDAR_NAME = "전남대학교 합창단";
    private final JdbcTemplate jdbc;
    private final MemberRepository members;
    private final EventRepository events;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public CalendarFeedService(JdbcTemplate jdbc, MemberRepository members, EventRepository events, Clock clock) {
        this.jdbc = jdbc;
        this.members = members;
        this.events = events;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public String token(Member member) {
        List<String> tokens = jdbc.queryForList("SELECT token FROM calendar_feed WHERE member_id = ?", String.class, member.getId());
        return tokens.isEmpty() ? null : tokens.getFirst();
    }

    // 처음이면 만들고, 이미 있으면 바꿉니다. 바꾸면 옛 주소로 연결한 캘린더는 더 읽지 못합니다.
    @Transactional
    public String issue(Member member) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        jdbc.update("INSERT INTO calendar_feed (member_id, token, created_at) VALUES (?, ?, ?) "
                + "ON CONFLICT (member_id) DO UPDATE SET token = EXCLUDED.token, created_at = EXCLUDED.created_at",
                member.getId(), token, Timestamp.from(clock.instant()));
        return token;
    }

    // 내가 참석 대상인 일정만 싣습니다. 홈의 "다가오는 내 일정"과 같은 규칙이고, 취소된 일정은 뺍니다.
    @Transactional(readOnly = true)
    public String calendar(String token) {
        List<Long> owners = jdbc.queryForList("SELECT member_id FROM calendar_feed WHERE token = ?", Long.class, token);
        Member member = owners.isEmpty() ? null : members.findById(owners.getFirst()).orElse(null);
        // 이용이 중단된 단원의 주소도 없는 주소와 똑같이 답합니다.
        if (member == null || member.getStatus() != AccountStatus.APPROVED) throw notFound();
        Instant now = clock.instant();
        return IcsWriter.write(CALENDAR_NAME, events.findOverlapping(now.minus(PAST), now.plus(AHEAD)).stream()
                .filter(event -> !event.isCancelled())
                .filter(event -> EventAccess.target(member.getMemberType(), member.getPart(), event.getKind(),
                        event.getPart(), event.isObEligible()))
                .map(CalendarFeedService::entry).toList());
    }

    private static IcsWriter.Entry entry(Event event) {
        return new IcsWriter.Entry(event.getId(), event.getTitle(), event.getDescription(), event.getStartAt(),
                event.getEndAt(), event.getUpdatedAt());
    }

    static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "CALENDAR_NOT_FOUND", "캘린더를 찾을 수 없습니다.");
    }
}
