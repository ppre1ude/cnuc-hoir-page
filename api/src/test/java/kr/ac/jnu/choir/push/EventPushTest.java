package kr.ac.jnu.choir.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executor;
import kr.ac.jnu.choir.event.EventRepository;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@Testcontainers
class EventPushTest {
    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
        registry.add("choir.push.public-key", () -> PushTestKeys.PUBLIC);
        registry.add("choir.push.private-key", () -> PushTestKeys.PRIVATE);
        registry.add("choir.push.subject", () -> PushTestKeys.SUBJECT);
    }

    // 운영에서는 발송이 다른 스레드에서 돕니다. 테스트는 결과를 바로 확인하려고 같은 스레드에서 돌립니다.
    @TestConfiguration static class SameThread {
        @Bean Executor taskExecutor() { return new SyncTaskExecutor(); }
    }

    // 다음 주의 정각입니다. 알림은 끝나지 않은 일정에만 나갑니다.
    static final Instant START = Instant.now().plus(7, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    @Autowired EventRepository events;
    @Autowired ObjectMapper mapper;
    @MockitoBean WebPushGateway gateway;
    MockMvc mvc;
    MockHttpSession admin;

    @BeforeEach void setup() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM push_subscription");
        when(gateway.send(anyString(), anyString(), anyString(), anyString(), anyString())).thenReturn(201);
        admin = session(member("ACTIVE", null, true));
    }

    private Member member(String type, String part, boolean isAdmin) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", "단원", "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = 'APPROVED', member_type = ?, part = ?, admin = ?, "
                + "email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?", type, part, isAdmin, member.getId());
        return members.findById(member.getId()).orElseThrow();
    }

    private String device(String type, String part) {
        String endpoint = "https://fcm.googleapis.com/fcm/send/" + UUID.randomUUID();
        jdbc.update("INSERT INTO push_subscription (member_id, endpoint, p256dh, auth, created_at) "
                + "VALUES (?, ?, 'p256dh', 'auth', CURRENT_TIMESTAMP(6))", member(type, part, false).getId(), endpoint);
        return endpoint;
    }

    private MockHttpSession session(Member member) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute("memberId", member.getId());
        session.setAttribute("authVersion", member.getAuthVersion());
        return session;
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String body) throws Exception {
        String csrf = mvc.perform(get("/api/v1/auth/csrf").session(admin)).andReturn().getResponse().getContentAsString()
                .split("\"token\":\"", 2)[1].split("\"", 2)[0];
        request.session(admin).header("X-CSRF-TOKEN", csrf);
        if (body != null) request.contentType("application/json").content(body);
        MockHttpServletResponse response = mvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).isLessThan(300);
        return response;
    }

    private String input(String title, String description, Instant start, String kind, String part, boolean ob) {
        Map<String, Object> input = new HashMap<>();
        input.put("title", title);
        input.put("description", description);
        input.put("startAt", start.toString());
        input.put("endAt", start.plus(2, ChronoUnit.HOURS).toString());
        input.put("kind", kind);
        input.put("part", part);
        input.put("obEligible", ob);
        input.put("publicVisible", false);
        return mapper.writeValueAsString(input);
    }

    private String input(Instant start) {
        return input("정기연습", "음악관", start, "REGULAR_REHEARSAL", null, false);
    }

    private long create(String body) throws Exception {
        return mapper.readTree(send(post("/api/v1/admin/events"), body).getContentAsString()).path("id").asLong();
    }

    private void update(long id, String body) throws Exception {
        send(put("/api/v1/admin/events/" + id), body);
    }

    private void cancel(long id) throws Exception {
        send(post("/api/v1/admin/events/" + id + "/cancel"), null);
    }

    private void restore(long id) throws Exception {
        send(post("/api/v1/admin/events/" + id + "/restore"), null);
    }

    private void verifySent(int times) throws Exception {
        verify(gateway, times(times)).send(anyString(), anyString(), anyString(), anyString(), anyString());
    }

    // 지금까지 보낸 알림 수를 확인하고, 마지막 알림 내용을 돌려줍니다.
    private JsonNode lastPayload(int sent) throws Exception {
        ArgumentCaptor<String> payloads = ArgumentCaptor.forClass(String.class);
        verify(gateway, times(sent)).send(anyString(), anyString(), anyString(), payloads.capture(), anyString());
        return mapper.readTree(payloads.getValue());
    }

    private static String period(Instant start) {
        return PushListener.when(start, start.plus(2, ChronoUnit.HOURS));
    }

    @Test void movingEventTellsAttendeesTheNewTime() throws Exception {
        String endpoint = device("ACTIVE", "TENOR");
        long id = create(input(START));
        verifySent(0);

        Instant moved = START.plus(1, ChronoUnit.HOURS);
        update(id, input(moved));

        ArgumentCaptor<String> payloads = ArgumentCaptor.forClass(String.class);
        verify(gateway).send(eq(endpoint), eq("p256dh"), eq("auth"), payloads.capture(), eq("event-" + id));
        JsonNode payload = mapper.readTree(payloads.getValue());
        assertThat(payload.path("title").asString()).isEqualTo("정기연습 시간 변경");
        assertThat(payload.path("body").asString()).isEqualTo(period(moved) + "에 진행합니다.");
        assertThat(payload.path("url").asString()).isEqualTo("/events/" + id);
        assertThat(payload.path("tag").asString()).isEqualTo("event-" + id);
    }

    // 오타를 고칠 때마다 알림이 가면 단원들이 알림을 끕니다.
    @Test void editingOnlyTitleOrDescriptionSendsNothing() throws Exception {
        device("ACTIVE", "TENOR");
        long id = create(input(START));
        update(id, input("정기연습(음악관)", "음악관 301호", START, "REGULAR_REHEARSAL", null, false));
        verifySent(0);
    }

    // DB는 마이크로초까지만 저장하므로, 그보다 작은 자리만 다른 시각은 같은 시각입니다.
    @Test void timeDifferingBelowStoredPrecisionSendsNothing() throws Exception {
        device("ACTIVE", "TENOR");
        long id = create(input(START));
        update(id, input("정기연습 수정", "음악관", START.plusNanos(123), "REGULAR_REHEARSAL", null, false));
        verifySent(0);
    }

    // 반올림으로 저장된 시각이 바뀌는 경계에서는 알림도 나가야 저장된 시각과 맞습니다.
    @Test void timeRoundedUpOnStorageSendsChange() throws Exception {
        device("ACTIVE", "TENOR");
        long id = create(input(START));
        update(id, input("정기연습", "음악관", START.plusNanos(500), "REGULAR_REHEARSAL", null, false));
        assertThat(events.findById(id).orElseThrow().getStartAt()).isEqualTo(START.plusNanos(1000));
        verifySent(1);
    }

    @Test void cancellingSendsOnceAndRestoringSendsTheCurrentTime() throws Exception {
        device("ACTIVE", "TENOR");
        long id = create(input(START));

        cancel(id);
        JsonNode cancelled = lastPayload(1);
        assertThat(cancelled.path("title").asString()).isEqualTo("정기연습 취소");
        assertThat(cancelled.path("body").asString()).isEqualTo(period(START) + " 일정이 취소되었습니다.");

        cancel(id);
        verifySent(1);

        // 취소된 동안 바꾼 시간은 되돌릴 때 함께 알립니다.
        Instant moved = START.plus(1, ChronoUnit.DAYS);
        update(id, input(moved));
        verifySent(1);

        restore(id);
        JsonNode restored = lastPayload(2);
        assertThat(restored.path("title").asString()).isEqualTo("정기연습 다시 진행");
        assertThat(restored.path("body").asString()).isEqualTo("취소했던 일정을 " + period(moved) + "에 다시 진행합니다.");

        restore(id);
        verifySent(2);
    }

    // 지난 일정은 기록을 바로잡는 것이라 알리지 않습니다.
    @Test void finishedEventSendsNothing() throws Exception {
        device("ACTIVE", "TENOR");
        Instant past = Instant.now().minus(3, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);
        long id = create(input(past));
        update(id, input(past.plus(1, ChronoUnit.HOURS)));
        cancel(id);
        restore(id);
        verifySent(0);
    }

    @Test void partRehearsalGoesOnlyToThatPart() throws Exception {
        String tenor = device("ACTIVE", "TENOR");
        device("ACTIVE", "BASS");
        device("ACTIVE", null);
        long id = create(input("테너 파트연습", "", START, "PART_REHEARSAL", "TENOR", false));
        cancel(id);
        verify(gateway).send(eq(tenor), anyString(), anyString(), anyString(), anyString());
        verifySent(1);
    }

    @Test void obHearsOnlyAboutEventsOpenToOb() throws Exception {
        String active = device("ACTIVE", "ALTO");
        String ob = device("OB", "ALTO");
        long closed = create(input("정기연습", "", START, "REGULAR_REHEARSAL", null, false));
        long open = create(input("정기공연", "", START, "EVENT", null, true));

        cancel(closed);
        verify(gateway).send(eq(active), anyString(), anyString(), anyString(), eq("event-" + closed));
        verify(gateway, never()).send(eq(ob), anyString(), anyString(), anyString(), eq("event-" + closed));

        cancel(open);
        verify(gateway).send(eq(active), anyString(), anyString(), anyString(), eq("event-" + open));
        verify(gateway).send(eq(ob), anyString(), anyString(), anyString(), eq("event-" + open));
        verifySent(3);
    }
}
