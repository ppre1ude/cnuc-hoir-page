package kr.ac.jnu.choir.supply;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import kr.ac.jnu.choir.auth.Permission;
import kr.ac.jnu.choir.auth.PermissionService;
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

// 보기와 빌리기는 활동 단원 모두, 비품을 더하고 고치고 지우는 일과 대신 반납은 비품 담당입니다.
@RestController
@RequestMapping("/api/v1")
public class SupplyController {
    private final SessionMemberService sessions;
    private final PermissionService permissions;
    private final SupplyService supplies;

    public SupplyController(SessionMemberService sessions, PermissionService permissions, SupplyService supplies) {
        this.sessions = sessions;
        this.permissions = permissions;
        this.supplies = supplies;
    }

    @GetMapping("/supplies")
    public List<SupplyService.Item> list(HttpServletRequest request) {
        return supplies.list(sessions.requireActive(request));
    }

    @PostMapping("/supplies/{id}/loans")
    public ResponseEntity<Map<String, Long>> borrow(HttpServletRequest request, @PathVariable long id) {
        Member member = sessions.requireActive(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", supplies.borrow(id, member)));
    }

    @PostMapping("/supplies/loans/{loanId}/return")
    public ResponseEntity<Void> giveBack(HttpServletRequest request, @PathVariable long loanId) {
        Member member = sessions.requireActive(request);
        supplies.giveBack(loanId, member, permissions.of(member).contains(Permission.MANAGE_SUPPLIES));
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/admin/supplies")
    public ResponseEntity<SupplyService.Item> create(HttpServletRequest request, @Valid @RequestBody ItemInput body) {
        Member actor = sessions.require(request, Permission.MANAGE_SUPPLIES);
        return ResponseEntity.status(HttpStatus.CREATED).body(supplies.create(body.name(), body.note(), body.quantity(), actor));
    }

    @PutMapping("/admin/supplies/{id}")
    public SupplyService.Item update(HttpServletRequest request, @PathVariable long id, @Valid @RequestBody ItemInput body) {
        Member actor = sessions.require(request, Permission.MANAGE_SUPPLIES);
        return supplies.update(id, body.name(), body.note(), body.quantity(), actor);
    }

    @DeleteMapping("/admin/supplies/{id}")
    public ResponseEntity<Void> archive(HttpServletRequest request, @PathVariable long id) {
        Member actor = sessions.require(request, Permission.MANAGE_SUPPLIES);
        supplies.archive(id, actor);
        return ResponseEntity.noContent().build();
    }

    public record ItemInput(@NotBlank @Size(max = 60) String name, @NotNull @Size(max = 300) String note,
            @NotNull @Min(1) @Max(999) Integer quantity) {}
}
