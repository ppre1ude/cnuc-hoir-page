package kr.ac.jnu.choir.push;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import kr.ac.jnu.choir.event.EventAccess;
import kr.ac.jnu.choir.event.EventChanged;
import kr.ac.jnu.choir.notice.NoticePublished;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

// 공지 게시와 일정 변화를 알림으로 보냅니다. 저장이 끝난 뒤 다른 스레드에서 보내므로,
// 발송이 느리거나 실패해도 게시나 수정 요청은 영향받지 않습니다.
@Component
public class PushListener {
    private static final int PREVIEW_LENGTH = 80;
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter DAY_TIME = DateTimeFormatter.ofPattern("M월 d일(E) HH:mm", Locale.KOREAN)
            .withZone(SEOUL);
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm").withZone(SEOUL);

    private final PushService push;
    private final PushDeviceRepository devices;
    private final PushSender sender;

    public PushListener(PushService push, PushDeviceRepository devices, PushSender sender) {
        this.push = push;
        this.devices = devices;
        this.sender = sender;
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void on(NoticePublished event) {
        if (!push.enabled()) return;
        sender.broadcast(devices.findAllOfApprovedMembers(), "notice-" + event.noticeId(), event.title(),
                preview(event.body()), "/notices?notice=" + event.noticeId());
    }

    // 참석 대상에게만 보냅니다. 활동 단원(OB 참여 대상이면 OB도)이고, 파트연습이면 그 파트 단원입니다.
    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void on(EventChanged event) {
        if (!push.enabled()) return;
        String when = when(event.startAt(), event.endAt());
        String title = event.title() + switch (event.change()) {
            case MOVED -> " 시간 변경";
            case CANCELLED -> " 취소";
            case RESTORED -> " 다시 진행";
        };
        String body = switch (event.change()) {
            case MOVED -> when + "에 진행합니다.";
            case CANCELLED -> when + " 일정이 취소되었습니다.";
            case RESTORED -> "취소했던 일정을 " + when + "에 다시 진행합니다.";
        };
        List<PushDevice> targets = devices.findAllOfApprovedMembers().stream()
                .filter(device -> EventAccess.target(device.getMember().getMemberType(), device.getMember().getPart(),
                        event.kind(), event.part(), event.obEligible()))
                .toList();
        sender.broadcast(targets, "event-" + event.eventId(), title, body, "/events/" + event.eventId());
    }

    // 알림에는 본문 앞부분만 한 줄로 보입니다. 이모지가 반쪽으로 잘리지 않게 글자(코드 포인트) 단위로 셉니다.
    static String preview(String body) {
        String line = body.strip().replaceAll("(?U)\\s+", " ");
        if (line.codePointCount(0, line.length()) <= PREVIEW_LENGTH) return line;
        return line.substring(0, line.offsetByCodePoints(0, PREVIEW_LENGTH)) + "…";
    }

    // "12월 20일(토) 14:00~17:00"처럼 서울 시각으로 적습니다. 끝나는 날이 다르면 끝에도 날짜를 붙입니다.
    static String when(Instant start, Instant end) {
        boolean sameDay = start.atZone(SEOUL).toLocalDate().equals(end.atZone(SEOUL).toLocalDate());
        return DAY_TIME.format(start) + "~" + (sameDay ? TIME : DAY_TIME).format(end);
    }
}
