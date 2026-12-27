package kr.ac.jnu.choir.auth;

import java.nio.charset.StandardCharsets;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

/**
 * e2e 묶음(npm run test:e2e)에서만 쓰는 구글 로그인 대역입니다.
 * 구글의 공개 키 대신 실행기가 실행마다 새로 만든 키로 서명한 토큰을 받습니다.
 * 서명 말고는 진짜와 같은 검사(발급자, 대상, 이메일 확인, 준비값)를 그대로 거칩니다.
 *
 * 운영에서 켜지지 않게 세 가지를 모두 요구합니다. e2e 프로필, e2e 전용 가짜 클라이언트 ID, 32바이트 이상 서명 키.
 * 운영은 진짜 클라이언트 ID가 있어야 로그인이 되므로, 운영 설정에 프로필만 잘못 켜면 서버가 뜨지 않습니다.
 */
@Configuration
@Profile("e2e")
class E2eGoogleLoginConfig {
    /** 구글이 발급할 수 없는 주소(.invalid)라 진짜 클라이언트 ID와 겹치지 않습니다. */
    static final String CLIENT_ID = "e2e.apps.googleusercontent.invalid";

    @Bean
    @Primary
    GoogleIdentityVerifier e2eGoogleIdentityVerifier(@Value("${choir.google.client-id:}") String clientId,
            @Value("${choir.e2e.google-signing-key:}") String signingKey) {
        if (!CLIENT_ID.equals(clientId)) {
            throw new IllegalStateException("e2e 프로필은 e2e 전용 구글 클라이언트 ID에서만 켤 수 있습니다.");
        }
        byte[] key = signingKey.getBytes(StandardCharsets.UTF_8);
        if (key.length < 32) throw new IllegalStateException("e2e 서명 키는 32바이트 이상이어야 합니다.");
        return new GoogleIdentityVerifier(clientId,
                NimbusJwtDecoder.withSecretKey(new SecretKeySpec(key, "HmacSHA256")).build());
    }
}
