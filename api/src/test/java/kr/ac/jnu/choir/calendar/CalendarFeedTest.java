package kr.ac.jnu.choir.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import kr.ac.jnu.choir.event.EventKind;
import kr.ac.jnu.choir.event.EventService;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import kr.ac.jnu.choir.member.Part;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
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
class CalendarFeedTest {
    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
    }

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired MemberRepository members;
    @Autowired EventService events;
    @Autowired JdbcTemplate jdbc;
    MockMvc mvc;

    @BeforeEach void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM calendar_feed");
        jdbc.update("DELETE FROM event");
    }

    private Member member(String status, String type, String part) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", "단원", "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = ?, member_type = ?, part = ?, email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
                status, type, part, member.getId());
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

    private String issue(Member member) throws Exception {
        MockHttpSession session = session(member);
        MockHttpServletResponse response = mvc.perform(post("/api/v1/calendar-feed").session(session)
                .header("X-CSRF-TOKEN", csrf(session))).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return response.getContentAsString().split("\"token\":\"", 2)[1].split("\"", 2)[0];
    }

    private long event(String title, Duration fromNow, EventKind kind, Part part, boolean obEligible) {
        Instant start = Instant.now().plus(fromNow);
        return events.create(title, "설명", start, start.plus(Duration.ofHours(2)), kind, part, obEligible, false, null).getId();
    }

    // 캘린더 앱은 로그인하지 않으므로 세션 없이 부릅니다.
    private MockHttpServletResponse calendar(String token) throws Exception {
        return mvc.perform(get("/api/v1/public/calendar/" + token + ".ics")).andReturn().getResponse();
    }

    @Test void memberIssuesKeepsAndReplacesTheAddress() throws Exception {
        Member member = member("APPROVED", "ACTIVE", "SOPRANO");
        assertThat(mvc.perform(get("/api/v1/calendar-feed").session(session(member))).andReturn().getResponse()
                .getContentAsString()).isEqualTo("{\"token\":null}");
        String first = issue(member);
        assertThat(first).matches("[A-Za-z0-9_-]{43}");
        assertThat(mvc.perform(get("/api/v1/calendar-feed").session(session(member))).andReturn().getResponse()
                .getContentAsString()).isEqualTo("{\"token\":\"" + first + "\"}");
        assertThat(calendar(first).getStatus()).isEqualTo(200);

        String second = issue(member);
        assertThat(second).isNotEqualTo(first);
        assertThat(calendar(first).getStatus()).isEqualTo(404);
        assertThat(calendar(second).getStatus()).isEqualTo(200);
    }

    @Test void calendarListsOnlyTheEventsTheMemberAttends() throws Exception {
        Member soprano = member("APPROVED", "ACTIVE", "SOPRANO");
        event("정기연습", Duration.ofDays(3), EventKind.REGULAR_REHEARSAL, null, false);
        event("소프라노 파트연습", Duration.ofDays(4), EventKind.PART_REHEARSAL, Part.SOPRANO, false);
        event("테너 파트연습", Duration.ofDays(4), EventKind.PART_REHEARSAL, Part.TENOR, false);
        event("지난주 연습", Duration.ofDays(-7), EventKind.REGULAR_REHEARSAL, null, false);
        event("두 달 전 연습", Duration.ofDays(-60), EventKind.REGULAR_REHEARSAL, null, false);
        events.cancel(event("취소된 연습", Duration.ofDays(5), EventKind.EXTRA_REHEARSAL, null, false));

        MockHttpServletResponse response = calendar(issue(soprano));
        assertThat(response.getContentType()).startsWith("text/calendar");
        String body = new String(response.getContentAsByteArray(), java.nio.charset.StandardCharsets.UTF_8);
        assertThat(body).startsWith("BEGIN:VCALENDAR\r\n").contains("X-WR-CALNAME:전남대학교 합창단")
                .contains("SUMMARY:정기연습", "SUMMARY:소프라노 파트연습", "SUMMARY:지난주 연습", "DESCRIPTION:설명")
                .doesNotContain("테너 파트연습", "두 달 전 연습", "취소된 연습");
    }

    @Test void obSeesOnlyTheEventsOpenToOb() throws Exception {
        Member ob = member("APPROVED", "OB", "BASS");
        event("정기연습", Duration.ofDays(3), EventKind.REGULAR_REHEARSAL, null, false);
        event("홈커밍", Duration.ofDays(10), EventKind.EVENT, null, true);
        String body = new String(calendar(issue(ob)).getContentAsByteArray(), java.nio.charset.StandardCharsets.UTF_8);
        assertThat(body).contains("SUMMARY:홈커밍").doesNotContain("정기연습");
    }

    @Test void calendarStopsWhenTheMemberLosesAccess() throws Exception {
        Member member = member("APPROVED", "ACTIVE", "ALTO");
        String token = issue(member);
        jdbc.update("UPDATE member SET status = 'REVOKED' WHERE id = ?", member.getId());
        assertThat(calendar(token).getStatus()).isEqualTo(404);
        assertThat(calendar("A".repeat(43)).getStatus()).isEqualTo(404);
        // 열쇠 모양이 아닌 값은 길이와 글자만 보고 돌려보냅니다.
        assertThat(calendar("a.b").getStatus()).isEqualTo(404);
        assertThat(calendar("A".repeat(200)).getStatus()).isEqualTo(404);
    }

    // 캘린더 앱은 text/calendar만 받겠다고 보내고, 읽기 전에 HEAD로 먼저 확인하기도 합니다.
    @Test void calendarAppsGetAPlainNotFoundAndMayProbeWithHead() throws Exception {
        Member member = member("APPROVED", "ACTIVE", "ALTO");
        String url = "/api/v1/public/calendar/" + issue(member) + ".ics";
        assertThat(mvc.perform(head(url)).andReturn().getResponse().getStatus()).isEqualTo(200);
        assertThat(mvc.perform(get(url).accept("text/calendar")).andReturn().getResponse().getStatus()).isEqualTo(200);
        jdbc.update("UPDATE member SET status = 'REVOKED' WHERE id = ?", member.getId());
        MockHttpServletResponse gone = mvc.perform(get(url).accept("text/calendar")).andReturn().getResponse();
        assertThat(gone.getStatus()).isEqualTo(404);
        assertThat(gone.getContentAsString()).isEmpty();
        assertThat(mvc.perform(get("/api/v1/public/calendar/a.b.ics").accept("text/calendar")).andReturn().getResponse().getStatus()).isEqualTo(404);
    }

    @Test void onlyApprovedMembersManageTheirAddress() throws Exception {
        assertThat(mvc.perform(get("/api/v1/calendar-feed")).andReturn().getResponse().getStatus()).isEqualTo(401);
        Member pending = member("APPROVAL_PENDING", null, null);
        assertThat(mvc.perform(get("/api/v1/calendar-feed").session(session(pending))).andReturn().getResponse()
                .getStatus()).isEqualTo(403);
        Member approved = member("APPROVED", "ACTIVE", "ALTO");
        assertThat(mvc.perform(post("/api/v1/calendar-feed").session(session(approved))).andReturn().getResponse()
                .getStatus()).isEqualTo(403);
    }
}
