package kr.ac.jnu.choir.event;

import java.time.Instant;
import kr.ac.jnu.choir.member.Part;

// 참석할 단원이 알아야 하는 변화가 있을 때 한 번 납니다. 시간이 바뀌거나, 취소되거나, 취소를 되돌릴 때입니다.
// 제목이나 설명만 고쳤거나 이미 끝난 일정이면 나지 않습니다.
public record EventChanged(long eventId, Change change, String title, Instant startAt, Instant endAt,
        EventKind kind, Part part, boolean obEligible) {
    public enum Change { MOVED, CANCELLED, RESTORED }
}
