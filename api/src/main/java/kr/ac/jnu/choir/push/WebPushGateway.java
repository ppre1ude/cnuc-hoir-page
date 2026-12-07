package kr.ac.jnu.choir.push;

import com.zerodeplibs.webpush.PushSubscription;
import com.zerodeplibs.webpush.VAPIDKeyPair;
import com.zerodeplibs.webpush.VAPIDKeyPairs;
import com.zerodeplibs.webpush.httpclient.StandardHttpClientRequestPreparer;
import com.zerodeplibs.webpush.key.PrivateKeySources;
import com.zerodeplibs.webpush.key.PublicKeySources;
import java.io.IOException;
import java.math.BigInteger;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.AlgorithmParameters;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.interfaces.ECPrivateKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPrivateKeySpec;
import java.security.spec.ECPublicKeySpec;
import java.time.Duration;
import java.util.Arrays;
import java.util.Base64;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

// 브라우저 회사의 알림 서버로 알림 한 건을 보냅니다. 내용은 기기 키로 암호화되어 중간 서버는 읽지 못합니다.
@Component
public class WebPushGateway {
    private final VAPIDKeyPair keys;
    private final String subject;
    // 주소가 바뀌었다는 응답은 따라가지 않습니다(기본값). 기기 주소는 등록할 때 허용한 서버로만 갑니다.
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    public WebPushGateway(@Value("${choir.push.public-key:}") String publicKey,
            @Value("${choir.push.private-key:}") String privateKey,
            @Value("${choir.push.subject:}") String subject) {
        this.subject = subject;
        boolean off = publicKey.isBlank() || privateKey.isBlank() || subject.isBlank();
        // 키가 틀린 채로 뜨면 게시할 때마다 조용히 실패하므로, 시작할 때 바로 멈춥니다.
        this.keys = off ? null : keyPair(publicKey, privateKey);
    }

    // npx web-push generate-vapid-keys 가 내는 꼴입니다. 공개키는 점 65바이트, 비공개키는 수 32바이트를 base64url로 적은 것.
    private static VAPIDKeyPair keyPair(String publicKey, String privateKey) {
        try {
            Base64.Decoder decoder = Base64.getUrlDecoder();
            AlgorithmParameters curve = AlgorithmParameters.getInstance("EC");
            curve.init(new ECGenParameterSpec("secp256r1"));
            ECParameterSpec spec = curve.getParameterSpec(ECParameterSpec.class);
            KeyFactory factory = KeyFactory.getInstance("EC");
            byte[] point = decoder.decode(publicKey);
            if (point.length != 65 || point[0] != 4) throw new IllegalArgumentException("public key is not an uncompressed point");
            ECPrivateKey key = (ECPrivateKey) factory.generatePrivate(
                    new ECPrivateKeySpec(new BigInteger(1, decoder.decode(privateKey)), spec));
            // 서로 다른 쌍에서 온 키는 형식이 맞아도 모든 발송이 거절됩니다. 한 번 서명해 보고 공개키로 확인합니다.
            Signature signature = Signature.getInstance("SHA256withECDSA");
            signature.initSign(key);
            signature.update(point);
            byte[] signed = signature.sign();
            signature.initVerify(factory.generatePublic(new ECPublicKeySpec(new ECPoint(
                    new BigInteger(1, Arrays.copyOfRange(point, 1, 33)), new BigInteger(1, Arrays.copyOfRange(point, 33, 65))), spec)));
            signature.update(point);
            if (!signature.verify(signed)) throw new IllegalArgumentException("keys are not a pair");
            return VAPIDKeyPairs.of(PrivateKeySources.ofECPrivateKey(key), PublicKeySources.ofUncompressedBytes(point));
        } catch (GeneralSecurityException | RuntimeException invalid) {
            throw new IllegalStateException(
                    "알림 키(PUSH_VAPID_PUBLIC_KEY, PUSH_VAPID_PRIVATE_KEY)의 형식이 틀렸거나 서로 짝이 아닙니다.", invalid);
        }
    }

    /** 알림 서버의 HTTP 상태 코드를 돌려줍니다. 404와 410은 기기가 알림을 끈 것입니다. */
    public int send(String endpoint, String p256dh, String auth, String payload, String topic)
            throws IOException, InterruptedException {
        if (keys == null) throw new IllegalStateException("알림 키가 설정되지 않았습니다.");
        PushSubscription.Keys deviceKeys = new PushSubscription.Keys();
        deviceKeys.setP256dh(p256dh);
        deviceKeys.setAuth(auth);
        PushSubscription device = new PushSubscription();
        device.setEndpoint(endpoint);
        device.setKeys(deviceKeys);
        HttpRequest request = StandardHttpClientRequestPreparer.getBuilder()
                .pushSubscription(device)
                .vapidJWTExpiresAfter(15, TimeUnit.MINUTES)
                .vapidJWTSubject(subject)
                .pushMessage(payload)
                // 하루 안에 기기가 켜지지 않으면 버립니다. 같은 공지의 알림은 topic으로 하나만 남습니다.
                .ttl(1, TimeUnit.DAYS)
                .urgencyNormal()
                .topic(topic)
                .build(keys)
                .toRequestBuilder().timeout(Duration.ofSeconds(10)).build();
        return http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
    }
}
