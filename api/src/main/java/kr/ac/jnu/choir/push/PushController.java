package kr.ac.jnu.choir.push;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import kr.ac.jnu.choir.auth.SessionMemberService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/push")
public class PushController {
    private final SessionMemberService sessions;
    private final PushService push;

    public PushController(SessionMemberService sessions, PushService push) {
        this.sessions = sessions;
        this.push = push;
    }

    @GetMapping("/config")
    public Config config() {
        return new Config(push.enabled(), push.enabled() ? push.publicKey() : null);
    }

    @PutMapping("/subscriptions")
    public ResponseEntity<Void> register(HttpServletRequest request, @Valid @RequestBody Subscription body) {
        push.register(sessions.requireApproved(request), body.endpoint(), body.keys().p256dh(), body.keys().auth());
        return ResponseEntity.noContent().build();
    }

    // 로그인이 풀린 기기에서도 알림을 끌 수 있어야 해서 로그인을 묻지 않습니다. 기기 주소를 아는 쪽만 지울 수 있습니다.
    @DeleteMapping("/subscriptions")
    public ResponseEntity<Void> unregister(@Valid @RequestBody Unsubscription body) {
        push.unregister(body.endpoint());
        return ResponseEntity.noContent().build();
    }

    public record Config(boolean enabled, String publicKey) {}
    public record Subscription(@NotBlank @Size(max = 1024) String endpoint, @NotNull @Valid Keys keys) {}
    public record Keys(@NotBlank @Size(max = 255) String p256dh, @NotBlank @Size(max = 255) String auth) {}
    public record Unsubscription(@NotBlank @Size(max = 1024) String endpoint) {}
}
