package kr.ac.jnu.choir.push;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

// 고른 기기들에 같은 알림을 보냅니다. 누구에게 무엇을 보낼지는 부르는 쪽이 정합니다.
@Component
public class PushSender {
    private static final Logger log = LoggerFactory.getLogger(PushSender.class);

    private final PushService push;
    private final WebPushGateway gateway;
    private final ObjectMapper mapper;

    public PushSender(PushService push, WebPushGateway gateway, ObjectMapper mapper) {
        this.push = push;
        this.gateway = gateway;
        this.mapper = mapper;
    }

    // 같은 공지나 일정의 알림은 tag가 같아, 기기에는 마지막 알림 하나만 남습니다.
    public void broadcast(List<PushDevice> targets, String topic, String title, String body, String url) {
        String payload = mapper.writeValueAsString(Map.of("title", title, "body", body, "url", url, "tag", topic));
        // ponytail: 기기마다 차례로 보내고 재시도하지 않습니다. 단원이 수백 명을 넘거나 누락이 문제가 되면 병렬 발송과 재시도를 넣으세요.
        for (PushDevice device : targets) {
            try {
                int status = gateway.send(device.getEndpoint(), device.getP256dh(), device.getAuth(), payload, topic);
                if (status == 404 || status == 410) {
                    // 기기에서 알림을 껐거나 앱을 지운 것입니다. 다음부터 보내지 않습니다.
                    push.unregister(device.getEndpoint());
                } else if (status < 200 || status >= 300) {
                    log.warn("push failed topic={} device={} status={}", topic, device.getId(), status);
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return;
            } catch (IOException | RuntimeException failure) {
                // 기기 주소에는 기기를 가리키는 값이 들어 있어 로그에 남기지 않습니다.
                log.warn("push failed topic={} device={} reason={}", topic, device.getId(),
                        failure.getClass().getSimpleName());
            }
        }
    }
}
