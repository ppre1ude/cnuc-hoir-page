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

import java.io.IOException;
import java.time.Clock;
import java.util.UUID;
import java.util.concurrent.Executor;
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
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@Testcontainers
class NoticePushTest {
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

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @MockitoBean WebPushGateway gateway;
    MockMvc mvc;
    Member admin;

    @BeforeEach void setup() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM push_subscription");
        jdbc.update("DELETE FROM notice");
        when(gateway.send(anyString(), anyString(), anyString(), anyString(), anyString())).thenReturn(201);
        admin = member("APPROVED", true);
    }

    private Member member(String status, boolean admin) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", "단원", "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = ?, admin = ?, email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
                status, admin, member.getId());
        return members.findById(member.getId()).orElseThrow();
    }

    private String device(Member owner) {
        String endpoint = "https://fcm.googleapis.com/fcm/send/" + UUID.randomUUID();
        jdbc.update("INSERT INTO push_subscription (member_id, endpoint, p256dh, auth, created_at) "
                + "VALUES (?, ?, 'p256dh', 'auth', CURRENT_TIMESTAMP(6))", owner.getId(), endpoint);
        return endpoint;
    }

    private MockHttpSession adminSession() {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute("memberId", admin.getId());
        session.setAttribute("authVersion", admin.getAuthVersion());
        return session;
    }

    private String csrf(MockHttpSession session) throws Exception {
        return mvc.perform(get("/api/v1/auth/csrf").session(session)).andReturn().getResponse()
                .getContentAsString().split("\"token\":\"", 2)[1].split("\"", 2)[0];
    }

    private String input(String title, String body, boolean published) {
        return mapper.writeValueAsString(java.util.Map.of("title", title, "body", body, "published", published));
    }

    private long create(String title, String body, boolean published) throws Exception {
        MockHttpSession session = adminSession();
        var response = mvc.perform(post("/api/v1/admin/notices").session(session).header("X-CSRF-TOKEN", csrf(session))
                .contentType("application/json").content(input(title, body, published))).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(201);
        return mapper.readTree(response.getContentAsString()).path("id").asLong();
    }

    private void update(long id, String title, boolean published) throws Exception {
        MockHttpSession session = adminSession();
        assertThat(mvc.perform(put("/api/v1/admin/notices/" + id).session(session).header("X-CSRF-TOKEN", csrf(session))
                .contentType("application/json").content(input(title, "본문", published))).andReturn().getResponse().getStatus())
                .isEqualTo(200);
    }

    private void verifySent(int times) throws Exception {
        verify(gateway, times(times)).send(anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test void publishingNewNoticeSendsToEveryApprovedDevice() throws Exception {
        String first = device(member("APPROVED", false));
        String second = device(member("APPROVED", false));
        long id = create("연습 안내", "토요일 2시\n음악관", true);

        ArgumentCaptor<String> endpoints = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> payloads = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> topics = ArgumentCaptor.forClass(String.class);
        verify(gateway, times(2)).send(endpoints.capture(), eq("p256dh"), eq("auth"), payloads.capture(), topics.capture());
        assertThat(endpoints.getAllValues()).containsExactlyInAnyOrder(first, second);
        assertThat(topics.getAllValues()).containsOnly("notice-" + id);
        JsonNode payload = mapper.readTree(payloads.getValue());
        assertThat(payload.path("title").asString()).isEqualTo("연습 안내");
        assertThat(payload.path("body").asString()).isEqualTo("토요일 2시 음악관");
        assertThat(payload.path("url").asString()).isEqualTo("/notices?notice=" + id);
        assertThat(payload.path("tag").asString()).isEqualTo("notice-" + id);
    }

    @Test void savingDraftSendsNothing() throws Exception {
        device(member("APPROVED", false));
        create("초안", "본문", false);
        verifySent(0);
    }

    @Test void editingPublishedNoticeSendsNothing() throws Exception {
        device(member("APPROVED", false));
        long id = create("게시", "본문", true);
        update(id, "고친 제목", true);
        verifySent(1);
    }

    @Test void publishingDraftSendsOnce() throws Exception {
        device(member("APPROVED", false));
        long id = create("초안", "본문", false);
        update(id, "게시", true);
        verifySent(1);
    }

    @Test void republishingSendsAgain() throws Exception {
        device(member("APPROVED", false));
        long id = create("게시", "본문", true);
        update(id, "내림", false);
        update(id, "다시 게시", true);
        verifySent(2);
    }

    @Test void skipsDevicesOfMembersWhoAreNotApproved() throws Exception {
        String approved = device(member("APPROVED", false));
        device(member("APPROVAL_PENDING", false));
        device(member("REVOKED", false));
        create("게시", "본문", true);
        verify(gateway).send(eq(approved), anyString(), anyString(), anyString(), anyString());
        verifySent(1);
    }

    @Test void removesDeviceWhenPushServiceSaysGone() throws Exception {
        Member owner = member("APPROVED", false);
        String gone = device(owner);
        String missing = device(owner);
        String broken = device(owner);
        when(gateway.send(eq(gone), anyString(), anyString(), anyString(), anyString())).thenReturn(410);
        when(gateway.send(eq(missing), anyString(), anyString(), anyString(), anyString())).thenReturn(404);
        when(gateway.send(eq(broken), anyString(), anyString(), anyString(), anyString())).thenReturn(500);
        create("게시", "본문", true);
        assertThat(jdbc.queryForList("SELECT endpoint FROM push_subscription", String.class)).containsExactly(broken);
    }

    @Test void oneFailingDeviceDoesNotStopTheRest() throws Exception {
        Member owner = member("APPROVED", false);
        String down = device(owner);
        String fine = device(owner);
        when(gateway.send(eq(down), anyString(), anyString(), anyString(), anyString())).thenThrow(new IOException("연결 실패"));
        create("게시", "본문", true);
        verify(gateway).send(eq(fine), anyString(), anyString(), anyString(), anyString());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM push_subscription", Integer.class)).isEqualTo(2);
    }

    // 위 테스트들은 게시 응답이 돌아온 시점에 발송이 끝나 있다고 가정합니다. 그 가정이 깨지면 여기서 먼저 알립니다.
    @Test void sendsOnTheCallingThreadInTests() throws Exception {
        String endpoint = device(member("APPROVED", false));
        Thread[] sender = new Thread[1];
        when(gateway.send(eq(endpoint), anyString(), anyString(), anyString(), anyString())).thenAnswer(call -> {
            sender[0] = Thread.currentThread();
            return 201;
        });
        create("게시", "본문", true);
        assertThat(sender[0]).isSameAs(Thread.currentThread());
    }

    @Test void adminWithoutDevicesStillPublishes() throws Exception {
        create("게시", "본문", true);
        verify(gateway, never()).send(anyString(), anyString(), anyString(), anyString(), anyString());
    }
}
