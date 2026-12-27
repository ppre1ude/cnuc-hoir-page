package kr.ac.jnu.choir.faq;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import kr.ac.jnu.choir.auth.Permission;
import kr.ac.jnu.choir.auth.SessionMemberService;
import kr.ac.jnu.choir.member.Member;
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

// 쓰기 권한은 공지와 같습니다. 직책이 있는 단원이면 누구나 질문을 쓰고 고칩니다.
@RestController
@RequestMapping("/api/v1")
public class FaqController {
    private final SessionMemberService sessions;
    private final FaqService faqs;

    public FaqController(SessionMemberService sessions, FaqService faqs) {
        this.sessions = sessions;
        this.faqs = faqs;
    }

    // 로그인 없이 읽습니다. 게시한 질문만, 질문과 답만 나갑니다.
    @GetMapping("/public/faqs")
    public List<FaqService.PublicFaq> published() {
        return faqs.published();
    }

    @GetMapping("/admin/faqs")
    public List<FaqService.AdminFaq> all(HttpServletRequest request) {
        sessions.require(request, Permission.MANAGE_EVENTS);
        return faqs.all();
    }

    @GetMapping("/admin/faqs/{id}")
    public FaqService.AdminFaq get(HttpServletRequest request, @PathVariable long id) {
        sessions.require(request, Permission.MANAGE_EVENTS);
        return faqs.get(id);
    }

    @PostMapping("/admin/faqs")
    public ResponseEntity<FaqService.AdminFaq> create(HttpServletRequest request, @Valid @RequestBody FaqInput body) {
        Member actor = sessions.require(request, Permission.MANAGE_EVENTS);
        return ResponseEntity.status(HttpStatus.CREATED).body(faqs.create(body.question(), body.answer(), body.published(), actor));
    }

    @PutMapping("/admin/faqs/order")
    public ResponseEntity<Void> reorder(HttpServletRequest request, @Valid @RequestBody OrderInput body) {
        sessions.require(request, Permission.MANAGE_EVENTS);
        faqs.reorder(body.ids());
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/admin/faqs/{id}")
    public FaqService.AdminFaq update(HttpServletRequest request, @PathVariable long id, @Valid @RequestBody FaqInput body) {
        Member actor = sessions.require(request, Permission.MANAGE_EVENTS);
        return faqs.update(id, body.question(), body.answer(), body.published(), actor);
    }

    @DeleteMapping("/admin/faqs/{id}")
    public ResponseEntity<Void> delete(HttpServletRequest request, @PathVariable long id) {
        sessions.require(request, Permission.MANAGE_EVENTS);
        faqs.delete(id);
        return ResponseEntity.noContent().build();
    }

    public record FaqInput(@NotBlank @Size(max = 200) String question, @NotBlank @Size(max = 5000) String answer,
            @NotNull Boolean published) {}
    // 질문을 만드는 데 개수 한도가 없으니 여기에도 한도를 두지 않습니다. 한도가 있으면 그 수를 넘긴 뒤로 순서를 영영 바꾸지 못합니다.
    // 보낸 번호는 지금 있는 질문과 정확히 같을 때만 받으므로 길이는 FaqService.reorder에서 걸립니다.
    public record OrderInput(@NotEmpty List<@NotNull Long> ids) {}
}
