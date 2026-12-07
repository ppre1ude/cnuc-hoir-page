package kr.ac.jnu.choir.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.time.Clock;
import java.util.UUID;
import java.util.concurrent.Executor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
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

// 키를 넣지 않은 환경입니다. 알림 기능은 꺼지고 나머지는 그대로 돌아야 합니다.
@SpringBootTest
@Testcontainers
class PushDisabledApiTest {
    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
        // 실행하는 자리에 PUSH_VAPID_* 가 잡혀 있어도 이 테스트는 꺼진 상태로 돕니다.
        registry.add("choir.push.public-key", () -> "");
        registry.add("choir.push.private-key", () -> "");
        registry.add("choir.push.subject", () -> "");
    }

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean WebPushGateway gateway;
    MockMvc mvc;

    // 발송이 다른 스레드로 넘어가면 "보내지 않았다"를 확인할 수 없어 같은 스레드에서 돌립니다.
    @TestConfiguration static class SameThread {
        @Bean Executor taskExecutor() { return new SyncTaskExecutor(); }
    }

    @BeforeEach void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
    }

    @Test void configIsOffWithoutKeys() throws Exception {
        var response = mvc.perform(get("/api/v1/push/config")).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentAsString()).contains("\"enabled\":false", "\"publicKey\":null");
    }

    private MockHttpSession adminSession() {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", "단원", "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = 'APPROVED', admin = TRUE, email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
                member.getId());
        member = members.findById(member.getId()).orElseThrow();
        MockHttpSession session = new MockHttpSession();
        session.setAttribute("memberId", member.getId());
        session.setAttribute("authVersion", member.getAuthVersion());
        return session;
    }

    private String csrf(MockHttpSession session) throws Exception {
        return mvc.perform(get("/api/v1/auth/csrf").session(session)).andReturn().getResponse()
                .getContentAsString().split("\"token\":\"", 2)[1].split("\"", 2)[0];
    }

    @Test void sendsNothingWhenOff() throws Exception {
        MockHttpSession session = adminSession();
        jdbc.update("INSERT INTO push_subscription (member_id, endpoint, p256dh, auth, created_at) "
                + "VALUES (?, 'https://fcm.googleapis.com/fcm/send/left-over', 'p', 'a', CURRENT_TIMESTAMP(6))",
                session.getAttribute("memberId"));
        var response = mvc.perform(post("/api/v1/admin/notices").session(session).header("X-CSRF-TOKEN", csrf(session))
                .contentType("application/json").content("{\"title\":\"게시\",\"body\":\"본문\",\"published\":true}"))
                .andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(201);
        verifyNoInteractions(gateway);
    }

    @Test void registerFailsWhenOff() throws Exception {
        MockHttpSession session = adminSession();
        String csrf = csrf(session);
        var response = mvc.perform(put("/api/v1/push/subscriptions").session(session).header("X-CSRF-TOKEN", csrf)
                .contentType("application/json")
                .content("{\"endpoint\":\"https://fcm.googleapis.com/fcm/send/a\",\"keys\":{\"p256dh\":\"p\",\"auth\":\"a\"}}"))
                .andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(503);
        assertThat(response.getContentAsString()).contains("PUSH_DISABLED");
    }
}
