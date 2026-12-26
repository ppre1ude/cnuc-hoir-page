package kr.ac.jnu.choir.calendar;

import jakarta.servlet.http.HttpServletRequest;
import java.util.regex.Pattern;
import kr.ac.jnu.choir.auth.SessionMemberService;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class CalendarFeedController {
    private static final MediaType CALENDAR = MediaType.parseMediaType("text/calendar;charset=UTF-8");
    // 열쇠는 URL용 Base64 43자입니다. 그 밖의 값은 DB에 묻지 않고 돌려보냅니다.
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{43}");
    private final SessionMemberService sessions;
    private final CalendarFeedService feeds;

    public CalendarFeedController(SessionMemberService sessions, CalendarFeedService feeds) {
        this.sessions = sessions;
        this.feeds = feeds;
    }

    @GetMapping("/calendar-feed")
    public FeedResponse mine(HttpServletRequest request) {
        return new FeedResponse(feeds.token(sessions.requireApproved(request)));
    }

    @PostMapping("/calendar-feed")
    public FeedResponse issue(HttpServletRequest request) {
        return new FeedResponse(feeds.issue(sessions.requireApproved(request)));
    }

    // 캘린더 앱이 로그인 없이 주기적으로 읽는 주소입니다.
    @GetMapping("/public/calendar/{token}.ics")
    public ResponseEntity<String> calendar(@PathVariable String token) {
        if (!TOKEN.matcher(token).matches()) throw CalendarFeedService.notFound();
        return ResponseEntity.ok().contentType(CALENDAR).body(feeds.calendar(token));
    }

    public record FeedResponse(String token) {}
}
