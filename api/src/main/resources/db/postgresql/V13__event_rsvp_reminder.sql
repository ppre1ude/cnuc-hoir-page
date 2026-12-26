-- 참석 응답 요청 알림을 보낸 일정의 서울 날짜입니다. 같은 날짜로는 한 번만 보내고, 다른 날로 옮긴 일정은 새 날짜의 전날에 다시 보냅니다.
ALTER TABLE event ADD COLUMN rsvp_reminded_for DATE;
