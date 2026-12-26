-- 단원마다 하나씩 갖는 캘린더 구독 주소의 열쇠입니다. 새 주소를 받으면 값이 바뀌어 옛 주소는 바로 끊깁니다.
-- 단원이 주소를 언제든 다시 볼 수 있어야 해서 출석 코드처럼 평문으로 둡니다.
CREATE TABLE calendar_feed (
    member_id BIGINT NOT NULL CONSTRAINT pk_calendar_feed PRIMARY KEY
        CONSTRAINT fk_calendar_feed_member REFERENCES member (id) ON DELETE CASCADE,
    token VARCHAR(64) NOT NULL CONSTRAINT uq_calendar_feed_token UNIQUE,
    created_at TIMESTAMP(6) NOT NULL
);
