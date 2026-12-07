package kr.ac.jnu.choir.push;

import java.net.URI;
import java.net.URISyntaxException;
import java.time.Clock;
import java.util.List;
import java.util.Locale;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.member.Member;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PushService {
    private static final Logger log = LoggerFactory.getLogger(PushService.class);
    private static final List<String> PUSH_HOST_SUFFIXES = List.of(".push.services.mozilla.com", ".push.apple.com",
            ".notify.windows.com");

    private final PushDeviceRepository devices;
    private final Clock clock;
    private final String publicKey;
    private final boolean enabled;

    public PushService(PushDeviceRepository devices, Clock clock,
            @Value("${choir.push.public-key:}") String publicKey,
            @Value("${choir.push.private-key:}") String privateKey,
            @Value("${choir.push.subject:}") String subject) {
        this.devices = devices;
        this.clock = clock;
        this.publicKey = publicKey;
        // 세 값 중 하나라도 없으면 알림 기능만 꺼지고 나머지는 그대로 돕니다.
        this.enabled = !publicKey.isBlank() && !privateKey.isBlank() && !subject.isBlank();
    }

    public boolean enabled() { return enabled; }
    public String publicKey() { return publicKey; }

    @Transactional
    public void register(Member member, String endpoint, String p256dh, String auth) {
        if (!enabled) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "PUSH_DISABLED", "알림 기능이 꺼져 있습니다.");
        if (!isPushService(endpoint)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_SUBSCRIPTION", "알림 등록 정보를 확인해 주세요.");
        }
        devices.findByEndpoint(endpoint).ifPresentOrElse(device -> device.assign(member, p256dh, auth),
                () -> devices.save(new PushDevice(member, endpoint, p256dh, auth, clock)));
    }

    // 발송은 공지 저장이 끝난 뒤에 돌므로, 그때 부르는 삭제는 자기 트랜잭션에서 따로 끝냅니다.
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void unregister(String endpoint) {
        devices.deleteByEndpoint(endpoint);
    }

    // 서버가 이 주소로 요청을 보내므로, 브라우저 회사의 알림 서버가 아니면 받지 않습니다.
    static boolean isPushService(String endpoint) {
        URI uri;
        try {
            uri = new URI(endpoint);
        } catch (URISyntaxException invalid) {
            return false;
        }
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null) return false;
        if (uri.getPort() != -1 && uri.getPort() != 443) return false;
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        boolean known = host.equals("fcm.googleapis.com") || PUSH_HOST_SUFFIXES.stream().anyMatch(host::endsWith);
        // 브라우저가 새 알림 서버를 쓰기 시작하면 여기서 막힙니다. 기기 주소의 나머지는 비밀이라 서버 이름만 남깁니다.
        if (!known) log.warn("push endpoint host rejected host={}", host);
        return known;
    }
}
