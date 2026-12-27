package kr.ac.jnu.choir.recruit;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import kr.ac.jnu.choir.auth.Permission;
import kr.ac.jnu.choir.auth.SessionMemberService;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.recruit.RecruitApplicationService.Application;
import kr.ac.jnu.choir.recruit.RecruitApplicationService.Reviewed;
import kr.ac.jnu.choir.recruit.RecruitmentService.Draft;
import kr.ac.jnu.choir.recruit.RecruitmentService.Recruitment;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

// 모집 관리입니다. 지원서에는 연락처가 있어 단장과 부단장(MANAGE_RECRUITMENT)만 엽니다.
@RestController
@RequestMapping("/api/v1/admin/recruitments")
public class RecruitAdminController {
    private final SessionMemberService sessions;
    private final RecruitmentService recruitments;
    private final RecruitApplicationService applications;
    private final Clock clock;

    public RecruitAdminController(SessionMemberService sessions, RecruitmentService recruitments,
            RecruitApplicationService applications, Clock clock) {
        this.sessions = sessions;
        this.recruitments = recruitments;
        this.applications = applications;
        this.clock = clock;
    }

    @GetMapping
    public List<AdminRecruitment> list(HttpServletRequest request) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        return recruitments.list().stream().map(this::view).toList();
    }

    @GetMapping("/{id}")
    public AdminRecruitment get(HttpServletRequest request, @PathVariable long id) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        return view(recruitments.get(id));
    }

    @PostMapping
    public ResponseEntity<AdminRecruitment> create(HttpServletRequest request, @Valid @RequestBody RecruitmentInput body) {
        Member actor = sessions.require(request, Permission.MANAGE_RECRUITMENT);
        return ResponseEntity.status(HttpStatus.CREATED).body(view(recruitments.create(body.draft(), actor)));
    }

    @PutMapping("/{id}")
    public AdminRecruitment update(HttpServletRequest request, @PathVariable long id, @Valid @RequestBody RecruitmentInput body) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        return view(recruitments.update(id, body.draft()));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(HttpServletRequest request, @PathVariable long id) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        recruitments.delete(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/applications")
    public List<Application> applications(HttpServletRequest request, @PathVariable long id) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        return applications.list(id);
    }

    @PutMapping("/{id}/applications/{applicationId}/status")
    public ResponseEntity<Void> decide(HttpServletRequest request, @PathVariable long id, @PathVariable long applicationId,
            @Valid @RequestBody StatusInput body) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        applications.decide(id, applicationId, body.status());
        return ResponseEntity.noContent().build();
    }

    // 정해 둔 상태를 지원자에게 보이게 합니다. 단계가 둘이면 두 번 누릅니다.
    // 화면에서 본 지원서와 상태를 함께 받습니다. 그사이 바뀐 것이 있으면 발표하지 않습니다.
    @PostMapping("/{id}/results")
    public ResponseEntity<Void> publishResults(HttpServletRequest request, @PathVariable long id, @Valid @RequestBody ResultsInput body) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        applications.publishResults(id, body.applications().stream().map((item) -> new Reviewed(item.id(), item.status())).toList());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/{id}/applications/{applicationId}")
    public ResponseEntity<Void> deleteApplication(HttpServletRequest request, @PathVariable long id, @PathVariable long applicationId) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        applications.delete(id, applicationId);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/{id}/applications")
    public ResponseEntity<Void> deleteApplications(HttpServletRequest request, @PathVariable long id) {
        sessions.require(request, Permission.MANAGE_RECRUITMENT);
        applications.deleteAll(id);
        return ResponseEntity.noContent().build();
    }

    private AdminRecruitment view(Recruitment item) {
        long count = recruitments.applicationCount(item.id());
        return new AdminRecruitment(item.id(), item.title(), item.opensAt(), item.closesAt(), item.intro(), item.privacyNotice(),
                item.questions(), item.firstPassNotice(), item.acceptNotice(), item.rejectNotice(), item.published(),
                item.state(clock.instant()), count, count > 0, item.resultsPublishedAt());
    }

    public record RecruitmentInput(@NotBlank @Size(max = 100) String title, @NotNull Instant opensAt, @NotNull Instant closesAt,
            @NotNull @Size(max = 5000) String intro, @NotBlank @Size(max = 3000) String privacyNotice,
            @NotNull @Size(max = 20) List<@NotBlank @Size(max = 300) String> questions,
            @NotNull @Size(max = 3000) String firstPassNotice, @NotNull @Size(max = 3000) String acceptNotice,
            @NotNull @Size(max = 3000) String rejectNotice, @NotNull Boolean published) {
        Draft draft() {
            return new Draft(title, opensAt, closesAt, intro, privacyNotice, questions, firstPassNotice, acceptNotice, rejectNotice, published);
        }
    }
    public record StatusInput(@NotNull ApplicationStatus status) {}
    // 지원서 수에 한도가 없으니 이 목록에도 한도를 두지 않습니다. 저장된 지원서와 정확히 같을 때만 받으므로 길이는 거기서 걸립니다.
    public record ResultsInput(@NotNull List<@NotNull @Valid ReviewedStatus> applications) {}
    public record ReviewedStatus(@NotNull Long id, @NotNull ApplicationStatus status) {}
    // locked는 지원서가 들어와 질문을 바꿀 수 없다는 뜻입니다.
    public record AdminRecruitment(Long id, String title, Instant opensAt, Instant closesAt, String intro, String privacyNotice,
            List<String> questions, String firstPassNotice, String acceptNotice, String rejectNotice, boolean published,
            RecruitState state, long applicationCount, boolean locked, Instant resultsPublishedAt) {}
}
