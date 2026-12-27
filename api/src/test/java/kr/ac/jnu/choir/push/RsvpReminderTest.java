package kr.ac.jnu.choir.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import kr.ac.jnu.choir.event.EventKind;
import kr.ac.jnu.choir.event.EventRsvpService;
import kr.ac.jnu.choir.event.EventService;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import kr.ac.jnu.choir.member.Part;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@Testcontainers
class RsvpReminderTest {
    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
        registry.add("choir.push.public-key", () -> PushTestKeys.PUBLIC);
        registry.add("choir.push.private-key", () -> PushTestKeys.PRIVATE);
        registry.add("choir.push.subject", () -> PushTestKeys.SUBJECT);
    }

    // 일정을 취소하면 나가는 알림도 같은 스레드에서 끝내, 응답 요청 알림만 셀 수 있게 합니다.
    @TestConfiguration static class SameThread {
        @Bean Executor taskExecutor() { return new SyncTaskExecutor(); }
    }

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final LocalDate TODAY = LocalDate.of(2026, 12, 19);

    @Autowired RsvpReminder reminder;
    @Autowired EventService events;
    @Autowired EventRsvpService rsvps;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @MockitoBean WebPushGateway gateway;
    @MockitoBean Clock clock;
    // 예약 실행은 진짜 시계로 돌아서, 저녁에 테스트하면 끼어들 수 있습니다. 가짜로 바꿔 직접 부를 때만 돌게 합니다.
    @MockitoBean TaskScheduler scheduler;
    Member operator;

    @BeforeEach void setup() throws Exception {
        now(TODAY);
        jdbc.update("DELETE FROM event_rsvp");
        jdbc.update("DELETE FROM event");
        jdbc.update("DELETE FROM push_subscription");
        when(gateway.send(anyString(), anyString(), anyString(), anyString(), anyString())).thenReturn(201);
        operator = member("ACTIVE", null);
    }

    // 그날 서울 19시입니다.
    private void now(LocalDate day) {
        Instant instant = at(day, 19);
        when(clock.instant()).thenReturn(instant);
        when(clock.withZone(SEOUL)).thenReturn(Clock.fixed(instant, SEOUL));
    }

    private static Instant at(LocalDate day, int hour) {
        return day.atTime(LocalTime.of(hour, 0)).atZone(SEOUL).toInstant();
    }

    private Member member(String type, String part) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", "단원", "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = 'APPROVED', member_type = ?, part = ?, "
                + "email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?", type, part, member.getId());
        return members.findById(member.getId()).orElseThrow();
    }

    private String device(Member owner) {
        String endpoint = "https://fcm.googleapis.com/fcm/send/" + UUID.randomUUID();
        jdbc.update("INSERT INTO push_subscription (member_id, endpoint, p256dh, auth, created_at) "
                + "VALUES (?, ?, 'p256dh', 'auth', CURRENT_TIMESTAMP(6))", owner.getId(), endpoint);
        return endpoint;
    }

    private long event(Instant start, EventKind kind, Part part, boolean ob) {
        return events.create("정기연습", "", start, start.plus(3, ChronoUnit.HOURS), kind, part, ob, false, operator).getId();
    }

    private long rehearsal(Instant start) {
        return event(start, EventKind.REGULAR_REHEARSAL, null, false);
    }

    private void verifySent(int times) throws Exception {
        verify(gateway, times(times)).send(anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test void remindsOnlyMembersWhoHaveNotAnswered() throws Exception {
        String silent = device(member("ACTIVE", "TENOR"));
        Member attending = member("ACTIVE", "TENOR");
        Member absent = member("ACTIVE", "BASS");
        device(attending);
        device(absent);
        long id = rehearsal(at(TODAY.plusDays(1), 14));
        rsvps.respond(attending, id, EventRsvpService.Choice.ATTENDING);
        rsvps.respond(absent, id, EventRsvpService.Choice.ABSENT);

        reminder.remind();

        ArgumentCaptor<String> payloads = ArgumentCaptor.forClass(String.class);
        verify(gateway).send(eq(silent), eq("p256dh"), eq("auth"), payloads.capture(), eq("rsvp-" + id));
        verifySent(1);
        JsonNode payload = mapper.readTree(payloads.getValue());
        assertThat(payload.path("title").asString()).isEqualTo("정기연습 참석 여부를 알려 주세요");
        assertThat(payload.path("body").asString()).isEqualTo("내일 12월 20일(일) 14:00~17:00 일정에 아직 응답하지 않았습니다.");
        assertThat(payload.path("url").asString()).isEqualTo("/events/" + id);
        assertThat(payload.path("tag").asString()).isEqualTo("rsvp-" + id);
    }

    // 10분마다 다시 보므로, 이미 보낸 일정을 또 보내면 저녁 내내 알림이 울립니다.
    @Test void remindsOncePerDay() throws Exception {
        device(member("ACTIVE", "TENOR"));
        rehearsal(at(TODAY.plusDays(1), 14));
        reminder.remind();
        reminder.remind();
        verifySent(1);
    }

    // 받을 사람을 고르다 DB 오류가 나도 그 저녁의 다음 차례에 보내야 합니다.
    @Test void databaseFailureLeavesTheEventForTheNextRun() throws Exception {
        device(member("ACTIVE", "TENOR"));
        rehearsal(at(TODAY.plusDays(1), 14));
        jdbc.execute("ALTER TABLE event_rsvp RENAME TO event_rsvp_gone");
        try {
            assertThatThrownBy(reminder::remind).isInstanceOf(DataAccessException.class);
        } finally {
            jdbc.execute("ALTER TABLE event_rsvp_gone RENAME TO event_rsvp");
        }
        verifySent(0);

        reminder.remind();
        verifySent(1);
    }

    // 앞 일정의 알림을 보내는 사이에 운영진이 뒤 일정의 시간을 바꾼 경우입니다. 옛 시간으로 알리면 안 됩니다.
    @Test void eventEditedMeanwhileIsSentLaterWithTheNewTime() throws Exception {
        device(member("ACTIVE", "TENOR"));
        long first = rehearsal(at(TODAY.plusDays(1), 10));
        long second = rehearsal(at(TODAY.plusDays(1), 14));
        doAnswer(sending -> {
            jdbc.update("UPDATE event SET start_at = start_at + INTERVAL '2 hours', end_at = end_at + INTERVAL '2 hours', "
                    + "updated_at = updated_at + INTERVAL '1 minute' WHERE id = ?", second);
            return 201;
        }).when(gateway).send(anyString(), anyString(), anyString(), anyString(), eq("rsvp-" + first));

        reminder.remind();
        verifySent(1);

        reminder.remind();
        ArgumentCaptor<String> payloads = ArgumentCaptor.forClass(String.class);
        verify(gateway).send(anyString(), anyString(), anyString(), payloads.capture(), eq("rsvp-" + second));
        assertThat(mapper.readTree(payloads.getValue()).path("body").asString()).contains("16:00~19:00");
        verifySent(2);
    }

    // 배포하는 동안에는 서버 두 대가 같은 시각에 돕니다.
    @Test void twoServersAtOnceSendOnlyOnce() throws Exception {
        device(member("ACTIVE", "TENOR"));
        for (int count = 0; count < 20; count++) rehearsal(at(TODAY.plusDays(1), 14));
        CompletableFuture.allOf(CompletableFuture.runAsync(reminder::remind), CompletableFuture.runAsync(reminder::remind))
                .get(30, TimeUnit.SECONDS);
        verifySent(20);
    }

    // 내일은 서울 날짜로 셉니다. 서울 0시는 UTC로 전날 15시입니다.
    @Test void looksOnlyAtTomorrowInSeoul() throws Exception {
        device(member("ACTIVE", "TENOR"));
        rehearsal(at(TODAY, 23));
        rehearsal(at(TODAY.plusDays(2), 0));
        reminder.remind();
        verifySent(0);

        rehearsal(at(TODAY.plusDays(1), 0));
        rehearsal(at(TODAY.plusDays(1), 23));
        reminder.remind();
        verifySent(2);
    }

    @Test void skipsCancelledEvents() throws Exception {
        long id = rehearsal(at(TODAY.plusDays(1), 14));
        events.cancel(id);
        device(member("ACTIVE", "TENOR"));
        reminder.remind();
        verifySent(0);
    }

    @Test void remindsAgainOnlyWhenMovedToAnotherDay() throws Exception {
        Instant start = at(TODAY.plusDays(1), 14);
        long id = rehearsal(start);
        String endpoint = device(member("ACTIVE", "TENOR"));
        reminder.remind();
        verifySent(1);

        jdbc.update("UPDATE event SET start_at = start_at + INTERVAL '1 hour', end_at = end_at + INTERVAL '1 hour' WHERE id = ?", id);
        reminder.remind();
        verifySent(1);

        jdbc.update("UPDATE event SET start_at = start_at + INTERVAL '7 days', end_at = end_at + INTERVAL '7 days' WHERE id = ?", id);
        clearInvocations(gateway);
        now(TODAY.plusDays(7));
        reminder.remind();
        verify(gateway).send(eq(endpoint), anyString(), anyString(), anyString(), eq("rsvp-" + id));
    }

    @Test void followsAttendanceTargets() throws Exception {
        String tenor = device(member("ACTIVE", "TENOR"));
        String bass = device(member("ACTIVE", "BASS"));
        String ob = device(member("OB", "TENOR"));
        Instant start = at(TODAY.plusDays(1), 14);
        long part = event(start, EventKind.PART_REHEARSAL, Part.TENOR, false);
        long open = event(start, EventKind.EVENT, null, true);

        reminder.remind();

        verify(gateway).send(eq(tenor), anyString(), anyString(), anyString(), eq("rsvp-" + part));
        for (String endpoint : new String[] {tenor, bass, ob}) {
            verify(gateway).send(eq(endpoint), anyString(), anyString(), anyString(), eq("rsvp-" + open));
        }
        verifySent(4);
    }

    // 잘못된 시각에 울리면 단원들이 알림을 끕니다. 서울 19시에 처음 돌고 22시부터는 돌지 않아야 합니다.
    @Test void runsInTheEvening() throws Exception {
        Scheduled schedule = RsvpReminder.class.getMethod("remind").getAnnotation(Scheduled.class);
        assertThat(schedule.zone()).isEqualTo("Asia/Seoul");
        CronExpression cron = CronExpression.parse(schedule.cron());
        assertThat(cron.next(TODAY.atTime(0, 0))).isEqualTo(TODAY.atTime(19, 0));
        assertThat(cron.next(TODAY.atTime(21, 50))).isEqualTo(TODAY.plusDays(1).atTime(19, 0));
    }
}
