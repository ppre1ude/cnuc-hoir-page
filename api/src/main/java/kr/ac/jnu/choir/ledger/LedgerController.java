package kr.ac.jnu.choir.ledger;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import kr.ac.jnu.choir.auth.Permission;
import kr.ac.jnu.choir.auth.SessionMemberService;
import kr.ac.jnu.choir.member.Member;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

// 보기는 활동 단원 모두, 쓰기는 총무와 단장입니다. 고친 기록도 활동 단원이 봅니다.
@RestController
@RequestMapping("/api/v1")
public class LedgerController {
    private final SessionMemberService sessions;
    private final LedgerService ledger;

    public LedgerController(SessionMemberService sessions, LedgerService ledger) {
        this.sessions = sessions;
        this.ledger = ledger;
    }

    @GetMapping("/ledger")
    public LedgerService.Ledger year(HttpServletRequest request, @RequestParam(required = false) Integer year) {
        sessions.requireActive(request);
        return ledger.year(year);
    }

    @GetMapping("/ledger/{id}/history")
    public List<LedgerService.Log> history(HttpServletRequest request, @PathVariable long id) {
        sessions.requireActive(request);
        return ledger.history(id);
    }

    @PostMapping("/admin/ledger")
    public ResponseEntity<LedgerService.Entry> create(HttpServletRequest request, @Valid @RequestBody EntryInput body) {
        Member actor = sessions.require(request, Permission.MANAGE_LEDGER);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ledger.create(body.occurredOn(), body.kind(), body.title(), body.amount(), body.memo(), actor));
    }

    @PutMapping("/admin/ledger/{id}")
    public LedgerService.Entry update(HttpServletRequest request, @PathVariable long id, @Valid @RequestBody EntryUpdate body) {
        Member actor = sessions.require(request, Permission.MANAGE_LEDGER);
        return ledger.update(id, body.occurredOn(), body.kind(), body.title(), body.amount(), body.memo(), body.reason(), body.version(), actor);
    }

    // 이유를 함께 받아야 해서 DELETE 대신 POST입니다. 중계가 DELETE의 본문을 지키는지 확인하지 못했습니다.
    @PostMapping("/admin/ledger/{id}/delete")
    public ResponseEntity<Void> delete(HttpServletRequest request, @PathVariable long id, @Valid @RequestBody Removal body) {
        Member actor = sessions.require(request, Permission.MANAGE_LEDGER);
        ledger.delete(id, body.reason(), body.version(), actor);
        return ResponseEntity.noContent().build();
    }

    public record EntryInput(@NotNull LocalDate occurredOn, @NotNull LedgerService.Kind kind, @NotBlank @Size(max = 100) String title,
            @NotNull @Min(1) @Max(1_000_000_000) Long amount, @NotNull @Size(max = 1000) String memo) {}
    // 고치기와 지우기에는 이유와, 화면이 그 줄을 본 판(version)이 함께 옵니다.
    public record EntryUpdate(@NotNull LocalDate occurredOn, @NotNull LedgerService.Kind kind, @NotBlank @Size(max = 100) String title,
            @NotNull @Min(1) @Max(1_000_000_000) Long amount, @NotNull @Size(max = 1000) String memo,
            @NotBlank @Size(max = 200) String reason, @NotNull @Min(1) Integer version) {}
    public record Removal(@NotBlank @Size(max = 200) String reason, @NotNull @Min(1) Integer version) {}
}
