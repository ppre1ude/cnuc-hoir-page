package kr.ac.jnu.choir.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.time.Clock;
import java.util.UUID;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest
@Testcontainers
@ExtendWith(OutputCaptureExtension.class)
class PushSubscriptionApiTest {
    static final String ENDPOINT = "https://fcm.googleapis.com/fcm/send/device-1";

    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
        registry.add("choir.push.public-key", () -> PushTestKeys.PUBLIC);
        registry.add("choir.push.private-key", () -> PushTestKeys.PRIVATE);
        registry.add("choir.push.subject", () -> PushTestKeys.SUBJECT);
    }

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    MockMvc mvc;

    @BeforeEach void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM push_subscription");
    }

    private Member member(String status) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", "단원", "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = ?, email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?", status, member.getId());
        return members.findById(member.getId()).orElseThrow();
    }

    private MockHttpSession session(Member member) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute("memberId", member.getId());
        session.setAttribute("authVersion", member.getAuthVersion());
        return session;
    }

    private String csrf(MockHttpSession session) throws Exception {
        return mvc.perform(get("/api/v1/auth/csrf").session(session)).andReturn().getResponse()
                .getContentAsString().split("\"token\":\"", 2)[1].split("\"", 2)[0];
    }

    // 브라우저의 subscription.toJSON()과 같은 꼴입니다. 서버가 쓰지 않는 expirationTime도 함께 옵니다.
    private static String subscription(String endpoint, String p256dh, String auth) {
        return "{\"endpoint\":\"" + endpoint + "\",\"expirationTime\":null,\"keys\":{\"p256dh\":\"" + p256dh
                + "\",\"auth\":\"" + auth + "\"}}";
    }

    private MockHttpServletResponse register(MockHttpSession session, String body) throws Exception {
        return mvc.perform(put("/api/v1/push/subscriptions").session(session).header("X-CSRF-TOKEN", csrf(session))
                .contentType("application/json").content(body)).andReturn().getResponse();
    }

    private int unregister(String endpoint) throws Exception {
        MockHttpSession anonymous = new MockHttpSession();
        return mvc.perform(delete("/api/v1/push/subscriptions").session(anonymous).header("X-CSRF-TOKEN", csrf(anonymous))
                .contentType("application/json").content("{\"endpoint\":\"" + endpoint + "\"}")).andReturn().getResponse().getStatus();
    }

    private int rows() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM push_subscription", Integer.class);
    }

    @Test void configGivesPublicKey() throws Exception {
        var response = mvc.perform(get("/api/v1/push/config")).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentAsString()).contains("\"enabled\":true", "\"publicKey\":\"" + PushTestKeys.PUBLIC + "\"");
    }

    @Test void approvedMemberRegistersDevice() throws Exception {
        Member member = member("APPROVED");
        assertThat(register(session(member), subscription(ENDPOINT, "p-1", "a-1")).getStatus()).isEqualTo(204);
        assertThat(rows()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT member_id FROM push_subscription WHERE endpoint = ?", Long.class, ENDPOINT))
                .isEqualTo(member.getId());
    }

    @Test void sameEndpointMovesToNewMember() throws Exception {
        Member first = member("APPROVED");
        Member second = member("APPROVED");
        register(session(first), subscription(ENDPOINT, "p-1", "a-1"));
        assertThat(register(session(second), subscription(ENDPOINT, "p-2", "a-2")).getStatus()).isEqualTo(204);
        assertThat(rows()).isEqualTo(1);
        var row = jdbc.queryForMap("SELECT member_id, p256dh, auth FROM push_subscription WHERE endpoint = ?", ENDPOINT);
        assertThat(row.get("member_id")).isEqualTo(second.getId());
        assertThat(row.get("p256dh")).isEqualTo("p-2");
        assertThat(row.get("auth")).isEqualTo("a-2");
    }

    @Test void pendingMemberCannotRegister() throws Exception {
        assertThat(register(session(member("APPROVAL_PENDING")), subscription(ENDPOINT, "p-1", "a-1")).getStatus()).isEqualTo(403);
        assertThat(rows()).isZero();
    }

    @Test void anonymousCannotRegister() throws Exception {
        assertThat(register(new MockHttpSession(), subscription(ENDPOINT, "p-1", "a-1")).getStatus()).isEqualTo(401);
        assertThat(rows()).isZero();
    }

    @Test void rejectsEndpointOutsidePushServices() throws Exception {
        MockHttpSession session = session(member("APPROVED"));
        for (String endpoint : new String[] {"https://example.com/x", "http://fcm.googleapis.com/x",
                "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com@evil.test/x",
                "https://fcm.googleapis.com:8443/x", "https://push.apple.com.evil.test/x", "not a url"}) {
            var response = register(session, subscription(endpoint, "p-1", "a-1"));
            assertThat(response.getStatus()).as(endpoint).isEqualTo(400);
            assertThat(response.getContentAsString()).as(endpoint).contains("INVALID_SUBSCRIPTION");
        }
        assertThat(rows()).isZero();
    }

    // 브라우저가 목록에 없는 알림 서버를 쓰기 시작하면 단원은 알림을 켤 수 없습니다. 어느 서버인지 로그로 알 수 있어야 합니다.
    @Test void logsTheHostItRefused(CapturedOutput output) throws Exception {
        register(session(member("APPROVED")), subscription("https://new-push.example.com/secret-device-token", "p-1", "a-1"));
        assertThat(output.getOut()).contains("host=new-push.example.com").doesNotContain("secret-device-token");
    }

    @Test void acceptsEveryKnownPushService() throws Exception {
        MockHttpSession session = session(member("APPROVED"));
        for (String endpoint : new String[] {"https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a",
                "https://web.push.apple.com/a", "https://wns2-sg2p.notify.windows.com/w/?token=a"}) {
            assertThat(register(session, subscription(endpoint, "p-1", "a-1")).getStatus()).as(endpoint).isEqualTo(204);
        }
        assertThat(rows()).isEqualTo(4);
    }

    @Test void rejectsMissingKeys() throws Exception {
        MockHttpSession session = session(member("APPROVED"));
        assertThat(register(session, "{\"endpoint\":\"" + ENDPOINT + "\"}").getStatus()).isEqualTo(400);
        assertThat(register(session, subscription(ENDPOINT, "", "a-1")).getStatus()).isEqualTo(400);
        assertThat(rows()).isZero();
    }

    @Test void anyoneCanUnregisterByEndpoint() throws Exception {
        register(session(member("APPROVED")), subscription(ENDPOINT, "p-1", "a-1"));
        assertThat(unregister(ENDPOINT)).isEqualTo(204);
        assertThat(rows()).isZero();
        assertThat(unregister(ENDPOINT)).isEqualTo(204);
    }
}
