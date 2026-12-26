package kr.ac.jnu.choir.recruit;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import kr.ac.jnu.choir.auth.GoogleIdentityVerifier.GoogleIdentity;
import kr.ac.jnu.choir.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

// 지원자는 단원이 아닙니다. 단원 행을 만들지 않고, 구글로 확인한 계정을 세션에만 적어 둡니다.
// 그래서 지원자가 가입 승인 대기열에 나타나지 않고, 지원자 세션으로는 단원 주소가 열리지 않습니다.
@Component
public class RecruitApplicants {
    private static final String SUBJECT = "recruitSubject";
    private static final String EMAIL = "recruitEmail";
    private static final String NAME = "recruitName";

    public Applicant start(HttpServletRequest request, GoogleIdentity identity) {
        HttpSession session = request.getSession();
        request.changeSessionId();
        session.setAttribute(SUBJECT, identity.subject());
        session.setAttribute(EMAIL, identity.email());
        session.setAttribute(NAME, identity.name());
        return new Applicant(identity.subject(), identity.email(), identity.name());
    }

    public Applicant require(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null || !(session.getAttribute(SUBJECT) instanceof String subject)
                || !(session.getAttribute(EMAIL) instanceof String email) || !(session.getAttribute(NAME) instanceof String name)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "RECRUIT_LOGIN_REQUIRED", "구글 계정으로 로그인해 주세요.");
        }
        return new Applicant(subject, email, name);
    }

    public void end(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) return;
        session.removeAttribute(SUBJECT);
        session.removeAttribute(EMAIL);
        session.removeAttribute(NAME);
    }

    public record Applicant(String subject, String email, String name) {}
}
