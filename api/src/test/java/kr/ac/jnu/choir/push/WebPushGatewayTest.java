package kr.ac.jnu.choir.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpServer;
import java.math.BigInteger;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

// 브라우저 회사의 알림 서버 자리에 로컬 서버를 세워, 실제로 나가는 요청을 확인합니다.
class WebPushGatewayTest {
    HttpServer server;
    String endpoint;
    int status = 201;
    String method;
    Headers headers;
    byte[] body;
    String p256dh;
    String auth;

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            method = exchange.getRequestMethod();
            headers = exchange.getRequestHeaders();
            body = exchange.getRequestBody().readAllBytes();
            exchange.sendResponseHeaders(status, -1);
            exchange.close();
        });
        server.start();
        endpoint = "http://127.0.0.1:" + server.getAddress().getPort() + "/push/device-1";

        // 기기(브라우저)가 알림을 켤 때 만드는 키와 같은 꼴입니다.
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        ECPublicKey key = (ECPublicKey) generator.generateKeyPair().getPublic();
        byte[] point = new byte[65];
        point[0] = 4;
        copy(key.getW().getAffineX(), point, 1);
        copy(key.getW().getAffineY(), point, 33);
        p256dh = Base64.getUrlEncoder().withoutPadding().encodeToString(point);
        byte[] secret = new byte[16];
        new SecureRandom().nextBytes(secret);
        auth = Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
    }

    private static void copy(BigInteger value, byte[] target, int offset) {
        byte[] bytes = value.toByteArray();
        int length = Math.min(bytes.length, 32);
        System.arraycopy(bytes, bytes.length - length, target, offset + 32 - length, length);
    }

    @AfterEach void stop() {
        server.stop(0);
    }

    private WebPushGateway gateway() {
        return new WebPushGateway(PushTestKeys.PUBLIC, PushTestKeys.PRIVATE, PushTestKeys.SUBJECT);
    }

    @Test void sendsEncryptedMessageSignedWithOurKey() throws Exception {
        int result = gateway().send(endpoint, p256dh, auth, "{\"title\":\"연습 안내\"}", "notice-7");
        assertThat(result).isEqualTo(201);
        assertThat(method).isEqualTo("POST");
        assertThat(headers.getFirst("Authorization")).startsWith("vapid ").contains(PushTestKeys.PUBLIC);
        assertThat(headers.getFirst("Content-Encoding")).isEqualTo("aes128gcm");
        assertThat(headers.getFirst("TTL")).isEqualTo("86400");
        assertThat(headers.getFirst("Topic")).isEqualTo("notice-7");
        assertThat(new String(body, StandardCharsets.UTF_8)).doesNotContain("연습 안내");
        assertThat(body.length).isGreaterThan(0);
    }

    @Test void returnsWhatThePushServiceAnswered() throws Exception {
        status = 410;
        assertThat(gateway().send(endpoint, p256dh, auth, "{}", "notice-7")).isEqualTo(410);
    }

    @Test void refusesToStartWithBrokenKeys() {
        assertThatThrownBy(() -> new WebPushGateway("not-a-key", "not-a-key", PushTestKeys.SUBJECT)).isInstanceOf(RuntimeException.class);
    }

    // 공개키와 비공개키를 서로 다른 쌍에서 붙여 넣으면 형식은 맞아도 모든 발송이 거절됩니다. 시작할 때 잡습니다.
    @Test void refusesToStartWhenTheKeysAreNotAPair() {
        assertThatThrownBy(() -> new WebPushGateway(p256dh, PushTestKeys.PRIVATE, PushTestKeys.SUBJECT))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test void staysIdleWithoutKeys() {
        assertThatCode(() -> new WebPushGateway("", "", "")).doesNotThrowAnyException();
        assertThatThrownBy(() -> new WebPushGateway("", "", "").send(endpoint, p256dh, auth, "{}", "notice-7"))
                .isInstanceOf(IllegalStateException.class);
    }
}
