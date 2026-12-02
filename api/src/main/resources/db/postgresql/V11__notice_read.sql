CREATE TABLE notice_read (
    notice_id BIGINT NOT NULL CONSTRAINT fk_notice_read_notice REFERENCES notice (id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL CONSTRAINT fk_notice_read_member REFERENCES member (id) ON DELETE CASCADE,
    read_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT pk_notice_read PRIMARY KEY (notice_id, member_id)
);

-- 기록을 시작하기 전에 게시된 공지는 모두 읽은 것으로 둡니다. 그러지 않으면 첫날 지난 공지가 전부 새 공지로 보입니다.
INSERT INTO notice_read (notice_id, member_id, read_at)
SELECT n.id, m.id, CURRENT_TIMESTAMP(6) AT TIME ZONE 'UTC' FROM notice n CROSS JOIN member m WHERE n.published;
