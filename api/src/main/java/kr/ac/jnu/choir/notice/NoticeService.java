package kr.ac.jnu.choir.notice;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.member.Member;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NoticeService {
    private final NoticeRepository notices;
    private final NoticePollService polls;
    private final NamedParameterJdbcTemplate jdbc;
    private final Clock clock;
    private final ApplicationEventPublisher events;

    public NoticeService(NoticeRepository notices, NoticePollService polls, JdbcTemplate jdbc, Clock clock,
            ApplicationEventPublisher events) {
        this.notices = notices;
        this.polls = polls;
        this.jdbc = new NamedParameterJdbcTemplate(jdbc);
        this.clock = clock;
        this.events = events;
    }

    @Transactional(readOnly = true)
    public Page<Notice> list(int page, int size, boolean admin) {
        if (page < 0 || size < 1 || size > 100) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_PAGE", "조회 조건을 확인해 주세요.");
        }
        var order = Sort.by(Sort.Order.desc("publishedAt"), Sort.Order.desc("id"));
        return admin ? notices.findAll(PageRequest.of(page, size, order))
                : notices.findByPublishedTrue(PageRequest.of(page, size, order));
    }

    @Transactional(readOnly = true)
    public Notice get(long id, boolean admin) {
        Notice notice = notices.findById(id).orElseThrow(this::missing);
        if (!admin && !notice.isPublished()) throw missing();
        return notice;
    }

    @Transactional
    public Notice create(String title, String body, boolean published, Member author) {
        return create(title, body, published, author, null);
    }

    @Transactional
    public Notice create(String title, String body, boolean published, Member author,
            NoticePollService.PollInput poll) {
        Notice notice = notices.saveAndFlush(new Notice(title, body, published, author, clock));
        if (poll != null) polls.create(notice.getId(), poll);
        if (published) announce(notice);
        return notice;
    }

    @Transactional
    public Notice update(long id, String title, String body, boolean published) {
        return update(id, title, body, published, null);
    }

    @Transactional
    public Notice update(long id, String title, String body, boolean published,
            NoticePollService.PollInput poll) {
        Notice notice = notices.findById(id).orElseThrow(this::missing);
        boolean wasPublished = notice.isPublished();
        notice.update(title, body, published, clock);
        if (poll != null) polls.create(id, poll);
        if (published && !wasPublished) announce(notice);
        return notice;
    }

    // 알림은 저장이 끝난 뒤에 나갑니다. 저장이 실패해 되돌려지면 알림도 나가지 않습니다.
    private void announce(Notice notice) {
        events.publishEvent(new NoticePublished(notice.getId(), notice.getTitle(), notice.getBody()));
    }

    @Transactional(readOnly = true)
    public Set<Long> readIds(List<Long> noticeIds, long memberId) {
        if (noticeIds.isEmpty()) return Set.of();
        return new HashSet<>(jdbc.queryForList("SELECT notice_id FROM notice_read "
                + "WHERE member_id = :memberId AND notice_id IN (:noticeIds)",
                Map.of("memberId", memberId, "noticeIds", noticeIds), Long.class));
    }

    @Transactional
    public void markRead(long id, long memberId) {
        get(id, false);
        jdbc.update("INSERT INTO notice_read (notice_id, member_id, read_at) VALUES (:id, :memberId, :now) "
                + "ON CONFLICT DO NOTHING", Map.of("id", id, "memberId", memberId,
                "now", LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC)));
    }

    private ApiException missing() {
        return new ApiException(HttpStatus.NOT_FOUND, "NOTICE_NOT_FOUND", "공지를 찾을 수 없습니다.");
    }
}
