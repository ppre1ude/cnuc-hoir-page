package kr.ac.jnu.choir.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import kr.ac.jnu.choir.common.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.http.HttpStatus;

/** e2e 로그인 대역이 운영 설정에서는 켜지지 않는다는 근거입니다. */
class E2eGoogleLoginConfigTest {
    private static final String REAL_CLIENT = "choir-client.apps.googleusercontent.com";
    private static final String RUN_KEY = "run-key-0123456789abcdef0123456789abcdef";
    private static final String OTHER_KEY = "other-key-0123456789abcdef0123456789abcdef";
    private final ApplicationContextRunner app = new ApplicationContextRunner()
            .withUserConfiguration(E2eGoogleLoginConfig.class);

    @Test void staysOffWithoutTheE2eProfileEvenWhenItsSettingsArePresent() {
        app.withPropertyValues("choir.google.client-id=" + E2eGoogleLoginConfig.CLIENT_ID,
                "choir.e2e.google-signing-key=" + RUN_KEY)
                .run(context -> assertThat(context).hasNotFailed().doesNotHaveBean(GoogleIdentityVerifier.class));
    }

    @Test void refusesToStartNextToARealGoogleClientId() {
        app.withPropertyValues("spring.profiles.active=e2e", "choir.google.client-id=" + REAL_CLIENT,
                "choir.e2e.google-signing-key=" + RUN_KEY)
                .run(context -> assertThat(context).getFailure().rootCause().hasMessageContaining("구글 클라이언트 ID"));
    }

    @Test void refusesToStartWithoutARunSigningKey() {
        app.withPropertyValues("spring.profiles.active=e2e", "choir.google.client-id=" + E2eGoogleLoginConfig.CLIENT_ID)
                .run(context -> assertThat(context).getFailure().rootCause().hasMessageContaining("서명 키"));
        app.withPropertyValues("spring.profiles.active=e2e", "choir.google.client-id=" + E2eGoogleLoginConfig.CLIENT_ID,
                "choir.e2e.google-signing-key=short")
                .run(context -> assertThat(context).getFailure().rootCause().hasMessageContaining("서명 키"));
    }

    @Test void acceptsOnlyTokensSignedWithTheRunKey() {
        app.withPropertyValues("spring.profiles.active=e2e", "choir.google.client-id=" + E2eGoogleLoginConfig.CLIENT_ID,
                "choir.e2e.google-signing-key=" + RUN_KEY)
                .run(context -> {
                    GoogleIdentityVerifier verifier = context.getBean(GoogleIdentityVerifier.class);
                    var identity = verifier.verify(token(RUN_KEY));
                    assertThat(identity.email()).isEqualTo("member@example.test");
                    assertThat(identity.authoritativeEmail()).isTrue();
                    assertThat(identity.nonce()).isEqualTo("test-nonce");
                    assertRejected(verifier, token(OTHER_KEY));
                });
    }

    // 프로필 없이 뜬 서버(운영)는 구글 키로만 확인하므로, e2e 클라이언트 ID가 잘못 들어가도 직접 서명한 토큰을 받지 않습니다.
    @Test void realVerifierRejectsLocallySignedTokens() throws Exception {
        assertRejected(new GoogleIdentityVerifier(E2eGoogleLoginConfig.CLIENT_ID), token(RUN_KEY));
    }

    private static void assertRejected(GoogleIdentityVerifier verifier, String credential) {
        assertThatThrownBy(() -> verifier.verify(credential))
                .isInstanceOfSatisfying(ApiException.class, error -> {
                    assertThat(error.getStatus()).isEqualTo(HttpStatus.UNAUTHORIZED);
                    assertThat(error.getCode()).isEqualTo("INVALID_GOOGLE_CREDENTIAL");
                });
    }

    private static String token(String key) throws Exception {
        var claims = new JWTClaimsSet.Builder().issuer("https://accounts.google.com")
                .audience(E2eGoogleLoginConfig.CLIENT_ID).subject("e2e-member@example.test")
                .claim("email", "member@example.test").claim("email_verified", true).claim("hd", "example.test")
                .claim("name", "단원").claim("nonce", "test-nonce")
                .issueTime(new Date()).expirationTime(Date.from(Instant.now().plusSeconds(300))).build();
        var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
        jwt.sign(new MACSigner(key.getBytes(StandardCharsets.UTF_8)));
        return jwt.serialize();
    }
}
