package kr.ac.jnu.choir.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.util.List;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.member.AccountStatus;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import kr.ac.jnu.choir.member.MemberType;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

@Service
public class SessionMemberService {
    private final MemberRepository members;
    private final PermissionService permissions;

    public SessionMemberService(MemberRepository members, PermissionService permissions) {
        this.members = members;
        this.permissions = permissions;
    }

    public Member current(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null || !(session.getAttribute("memberId") instanceof Long id)
                || !(session.getAttribute("authVersion") instanceof Long version)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "로그인이 필요합니다.");
        }
        Member member = members.findById(id).orElse(null);
        if (member == null || member.getAuthVersion() != version || member.getStatus() == AccountStatus.REVOKED) {
            session.invalidate();
            throw new ApiException(HttpStatus.UNAUTHORIZED, "SESSION_EXPIRED", "다시 로그인해 주세요.");
        }
        return member;
    }

    public Member requireApproved(HttpServletRequest request) {
        Member member = current(request);
        if (member.getStatus() != AccountStatus.APPROVED) {
            throw new ApiException(HttpStatus.FORBIDDEN, "APPROVAL_REQUIRED", "가입 승인 후 이용할 수 있습니다.");
        }
        return member;
    }

    // 회비와 비품처럼 지금 활동하는 단원의 일에 씁니다. 사이트 관리자는 단원 구분이 없어도 됩니다.
    public Member requireActive(HttpServletRequest request) {
        Member member = requireApproved(request);
        if (!member.isAdmin() && member.getMemberType() != MemberType.ACTIVE) {
            throw new ApiException(HttpStatus.FORBIDDEN, "ACTIVE_MEMBER_REQUIRED", "활동 단원만 이용할 수 있습니다.");
        }
        return member;
    }

    public Member require(HttpServletRequest request, Permission permission) {
        Member member = requireApproved(request);
        if (!permissions.of(member).contains(permission)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "PERMISSION_REQUIRED", "이 기능을 쓸 권한이 없습니다.");
        }
        return member;
    }

    public void authenticateRequest(HttpServletRequest request) {
        if (request.getSession(false) == null || request.getSession(false).getAttribute("memberId") == null) return;
        try {
            Member member = current(request);
            var authorities = new java.util.ArrayList<SimpleGrantedAuthority>();
            if (member.getStatus() == AccountStatus.APPROVED) {
                authorities.add(new SimpleGrantedAuthority("ROLE_MEMBER"));
            }
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(member.getId(), null, List.copyOf(authorities)));
        } catch (ApiException ignored) {
            SecurityContextHolder.clearContext();
        }
    }
}
