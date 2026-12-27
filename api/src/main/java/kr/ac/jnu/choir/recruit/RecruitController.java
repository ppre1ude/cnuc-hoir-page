package kr.ac.jnu.choir.recruit;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import kr.ac.jnu.choir.auth.ClientIpResolver;
import kr.ac.jnu.choir.auth.GoogleIdentityVerifier;
import kr.ac.jnu.choir.auth.GoogleLoginNonceService;
import kr.ac.jnu.choir.auth.LoginAttemptLimiter;
import kr.ac.jnu.choir.recruit.RecruitApplicants.Applicant;
import kr.ac.jnu.choir.recruit.RecruitApplicationService.Application;
import kr.ac.jnu.choir.recruit.RecruitApplicationService.Submitted;
import kr.ac.jnu.choir.recruit.RecruitmentService.Recruitment;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

// 로그인 없이 보는 모집 안내와, 구글로 로그인한 지원자가 쓰는 주소입니다. 단원 권한과는 상관없습니다.
@RestController
@RequestMapping("/api/v1")
public class RecruitController {
    private final RecruitmentService recruitments;
    private final RecruitApplicationService applications;
    private final RecruitApplicants applicants;
    private final GoogleIdentityVerifier google;
    private final GoogleLoginNonceService nonces;
    private final LoginAttemptLimiter limiter;
    private final ClientIpResolver clientIps;
    private final Clock clock;

    public RecruitController(RecruitmentService recruitments, RecruitApplicationService applications, RecruitApplicants applicants,
            GoogleIdentityVerifier google, GoogleLoginNonceService nonces, LoginAttemptLimiter limiter, ClientIpResolver clientIps,
            Clock clock) {
        this.recruitments = recruitments;
        this.applications = applications;
        this.applicants = applicants;
        this.google = google;
        this.nonces = nonces;
        this.limiter = limiter;
        this.clientIps = clientIps;
        this.clock = clock;
    }

    // 지금의 모집입니다. 게시된 모집이 없으면 null입니다. 질문과 결과 안내문은 싣지 않습니다.
    @GetMapping("/public/recruitment")
    public CurrentResponse current() {
        Instant now = clock.instant();
        return new CurrentResponse(recruitments.current().map((item) -> new PublicRecruitment(item.id(), item.title(),
                item.opensAt(), item.closesAt(), item.state(now), item.intro())).orElse(null));
    }

    // 단원 로그인과 같은 구글 확인, 같은 준비값, 같은 시도 제한을 씁니다. 단원 행은 만들지 않습니다.
    @PostMapping("/recruit/session")
    public ApplicantResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest request) {
        String ip = clientIps.resolve(request);
        limiter.reserve("RECRUIT_IP", ip, 50);
        var identity = google.verify(body.credential());
        nonces.consume(request, identity.nonce());
        Applicant applicant = applicants.start(request, identity);
        limiter.release("RECRUIT_IP", ip);
        return new ApplicantResponse(applicant.email(), applicant.name());
    }

    @PostMapping("/recruit/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request) {
        applicants.end(request);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/recruit/me")
    public MeResponse me(HttpServletRequest request) {
        Applicant applicant = applicants.require(request);
        Instant now = clock.instant();
        Recruitment recruitment = recruitments.current().orElse(null);
        if (recruitment == null) return new MeResponse(applicant.email(), applicant.name(), null, null);
        return new MeResponse(applicant.email(), applicant.name(),
                new ApplicantRecruitment(recruitment.id(), recruitment.title(), recruitment.opensAt(), recruitment.closesAt(),
                        recruitment.state(now), recruitment.intro(), recruitment.privacyNotice(), recruitment.questions()),
                applications.mine(applicant, recruitment.id()).map((item) -> mine(item, recruitment)).orElse(null));
    }

    // 주소의 번호는 지원 폼이 보여 준 모집입니다. 폼을 연 뒤 모집이 바뀌었으면 받지 않습니다.
    @PutMapping("/recruit/{recruitmentId}/application")
    public MyApplication submit(HttpServletRequest request, @PathVariable long recruitmentId, @Valid @RequestBody ApplicationInput body) {
        Applicant applicant = applicants.require(request);
        Submitted saved = applications.submit(applicant, recruitmentId, body.name(), body.phone(), body.questions(), body.answers(),
                body.consent());
        return mine(saved.application(), saved.recruitment());
    }

    @DeleteMapping("/recruit/{recruitmentId}/application")
    public ResponseEntity<Void> withdraw(HttpServletRequest request, @PathVariable long recruitmentId) {
        applications.withdraw(applicants.require(request), recruitmentId);
        return ResponseEntity.noContent().build();
    }

    // 지원자에게는 발표된 상태와 그에 맞는 안내문만 나갑니다.
    private static MyApplication mine(Application item, Recruitment recruitment) {
        return new MyApplication(item.name(), item.phone(), item.answers(), item.submittedAt(), item.updatedAt(),
                item.publishedStatus(), recruitment.noticeFor(item.publishedStatus()));
    }

    public record CurrentResponse(PublicRecruitment recruitment) {}
    public record PublicRecruitment(Long id, String title, Instant opensAt, Instant closesAt, RecruitState state, String intro) {}
    public record ApplicantRecruitment(Long id, String title, Instant opensAt, Instant closesAt, RecruitState state, String intro,
            String privacyNotice, List<String> questions) {}
    public record LoginRequest(@NotBlank String credential) {}
    public record ApplicantResponse(String email, String name) {}
    public record MeResponse(String email, String name, ApplicantRecruitment recruitment, MyApplication application) {}
    // questions는 지원 폼이 보여 준 질문입니다. 답과 같은 순서이고, 지금의 질문과 다르면 받지 않습니다.
    public record ApplicationInput(@NotBlank @Size(max = 40) String name, @NotBlank @Size(max = 20) String phone,
            @NotNull @Size(max = 20) List<@NotNull @Size(max = 300) String> questions,
            @NotNull @Size(max = 20) List<@NotNull @Size(max = 2000) String> answers, @NotNull Boolean consent) {}
    public record MyApplication(String name, String phone, List<String> answers, Instant submittedAt, Instant updatedAt,
            ApplicationStatus status, String notice) {}
}
