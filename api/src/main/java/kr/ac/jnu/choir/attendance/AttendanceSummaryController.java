package kr.ac.jnu.choir.attendance;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.List;
import kr.ac.jnu.choir.auth.Permission;
import kr.ac.jnu.choir.auth.SessionMemberService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class AttendanceSummaryController {
    private final SessionMemberService sessions;
    private final AttendanceSummaryService summaries;

    public AttendanceSummaryController(SessionMemberService sessions, AttendanceSummaryService summaries) {
        this.sessions = sessions;
        this.summaries = summaries;
    }

    @GetMapping("/attendance/me/summary")
    public AttendanceSummaryService.Counts mine(HttpServletRequest request, @RequestParam Instant from, @RequestParam Instant to) {
        return summaries.mine(sessions.requireApproved(request).getId(), from, to);
    }

    // 전체연습 출석은 운영진 누구나 다루므로 출석 관리와 같은 권한으로 엽니다.
    @GetMapping("/admin/attendance/summary")
    public List<AttendanceSummaryService.MemberSummary> everyone(HttpServletRequest request, @RequestParam Instant from,
            @RequestParam Instant to) {
        sessions.require(request, Permission.MANAGE_EVENTS);
        return summaries.everyone(from, to);
    }
}
