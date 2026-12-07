package kr.ac.jnu.choir.push;

import java.io.IOException;
import java.util.Map;
import kr.ac.jnu.choir.notice.NoticePublished;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import tools.jackson.databind.ObjectMapper;

@Component
public class NoticePushListener {
    private static final Logger log = LoggerFactory.getLogger(NoticePushListener.class);
    private static final int PREVIEW_LENGTH = 80;

    private final PushService push;
    private final PushDeviceRepository devices;
    private final WebPushGateway gateway;
    private final ObjectMapper mapper;

    public NoticePushListener(PushService push, PushDeviceRepository devices, WebPushGateway gateway, ObjectMapper mapper) {
        this.push = push;
        this.devices = devices;
        this.gateway = gateway;
        this.mapper = mapper;
    }

    // 공지 저장이 끝난 뒤 다른 스레드에서 보냅니다. 발송이 느리거나 실패해도 게시 요청은 영향받지 않습니다.
    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void on(NoticePublished event) {
        if (!push.enabled()) return;
        String topic = "notice-" + event.noticeId();
        String payload = mapper.writeValueAsString(Map.of("title", event.title(), "body", preview(event.body()),
                "url", "/notices?notice=" + event.noticeId(), "tag", topic));
        // ponytail: 기기마다 차례로 보내고 재시도하지 않습니다. 단원이 수백 명을 넘거나 누락이 문제가 되면 병렬 발송과 재시도를 넣으세요.
        for (PushDevice device : devices.findAllOfApprovedMembers()) {
            try {
                int status = gateway.send(device.getEndpoint(), device.getP256dh(), device.getAuth(), payload, topic);
                if (status == 404 || status == 410) {
                    // 기기에서 알림을 껐거나 앱을 지운 것입니다. 다음부터 보내지 않습니다.
                    push.unregister(device.getEndpoint());
                } else if (status < 200 || status >= 300) {
                    log.warn("push failed notice={} device={} status={}", event.noticeId(), device.getId(), status);
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return;
            } catch (IOException | RuntimeException failure) {
                // 기기 주소에는 기기를 가리키는 값이 들어 있어 로그에 남기지 않습니다.
                log.warn("push failed notice={} device={} reason={}", event.noticeId(), device.getId(),
                        failure.getClass().getSimpleName());
            }
        }
    }

    // 알림에는 본문 앞부분만 한 줄로 보입니다. 이모지가 반쪽으로 잘리지 않게 글자(코드 포인트) 단위로 셉니다.
    static String preview(String body) {
        String line = body.strip().replaceAll("(?U)\\s+", " ");
        if (line.codePointCount(0, line.length()) <= PREVIEW_LENGTH) return line;
        return line.substring(0, line.offsetByCodePoints(0, PREVIEW_LENGTH)) + "…";
    }
}
