package kr.ac.jnu.choir.ledger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Year;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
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
class LedgerTest {
    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
    }

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    MockMvc mvc;
    MockHttpSession treasurer;
    MockHttpSession member;

    @BeforeEach void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM ledger_entry_log");
        jdbc.update("DELETE FROM ledger_entry");
        treasurer = session(member("김총무", "TREASURER"));
        member = session(member("단원", null));
    }

    // role이 null이면 직책 없는 활동 단원입니다.
    private Member member(String name, String role) {
        Member saved = members.save(new Member(UUID.randomUUID() + "@example.org", name, "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = 'APPROVED', member_type = 'ACTIVE', email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?", saved.getId());
        if (role != null) {
            jdbc.update("INSERT INTO member_role (member_id, role, part, assigned_by_member_id, assigned_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(6))",
                    saved.getId(), role, role.equals("SECTION_LEAD") ? "ALTO" : null, saved.getId());
        }
        return members.findById(saved.getId()).orElseThrow();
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

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, MockHttpSession session, String json) throws Exception {
        request.session(session).header("X-CSRF-TOKEN", csrf(session));
        if (json != null) request.contentType("application/json").content(json);
        return mvc.perform(request).andReturn().getResponse();
    }

    private static String entry(String date, String kind, String title, long amount, String memo) {
        return "{\"occurredOn\":\"" + date + "\",\"kind\":\"" + kind + "\",\"title\":\"" + title + "\",\"amount\":" + amount
                + ",\"memo\":\"" + memo + "\"}";
    }

    private static String withReason(String entry, String reason) {
        return entry.substring(0, entry.length() - 1) + ",\"reason\":\"" + reason + "\"}";
    }

    private long create(String date, String kind, String title, long amount) throws Exception {
        MockHttpServletResponse response = send(post("/api/v1/admin/ledger"), treasurer, entry(date, kind, title, amount, ""));
        assertThat(response.getStatus()).isEqualTo(201);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).get("id").asLong();
    }

    private JsonNode ledger(MockHttpSession session, String query) throws Exception {
        MockHttpServletResponse response = mvc.perform(get("/api/v1/ledger" + query).session(session)).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8));
    }

    private JsonNode history(long id) throws Exception {
        MockHttpServletResponse response = mvc.perform(get("/api/v1/ledger/" + id + "/history").session(member)).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8));
    }

    private static List<String> texts(JsonNode array, String field) {
        List<String> values = new ArrayList<>();
        array.forEach(node -> values.add(node.get(field).asString()));
        return values;
    }

    private int status(MockHttpServletRequestBuilder request, MockHttpSession session) throws Exception {
        if (session != null) request.session(session);
        return mvc.perform(request).andReturn().getResponse().getStatus();
    }

    @Test void membersSeeTheBalanceAndOneYearOfEntries() throws Exception {
        create("2025-12-20", "INCOME", "이월", 100_000);
        create("2026-03-02", "INCOME", "1학기 회비", 300_000);
        create("2026-04-10", "EXPENSE", "악보 인쇄", 45_000);

        JsonNode year = ledger(member, "?year=2026");
        // 잔액은 모든 해의 합이고, 수입과 지출 합계는 고른 해의 것입니다.
        assertThat(year.get("balance").asLong()).isEqualTo(355_000);
        assertThat(year.get("year").asInt()).isEqualTo(2026);
        assertThat(year.get("income").asLong()).isEqualTo(300_000);
        assertThat(year.get("expense").asLong()).isEqualTo(45_000);
        // 최근 날짜가 위에 옵니다.
        assertThat(texts(year.get("entries"), "title")).containsExactly("악보 인쇄", "1학기 회비");
        JsonNode first = year.get("entries").get(0);
        assertThat(first.get("occurredOn").asString()).isEqualTo("2026-04-10");
        assertThat(first.get("kind").asString()).isEqualTo("EXPENSE");
        assertThat(first.get("amount").asLong()).isEqualTo(45_000);
        assertThat(first.get("deleted").asBoolean()).isFalse();
        assertThat(first.get("edited").asBoolean()).isFalse();

        JsonNode earlier = ledger(member, "?year=2025");
        assertThat(earlier.get("balance").asLong()).isEqualTo(355_000);
        assertThat(earlier.get("income").asLong()).isEqualTo(100_000);
        assertThat(earlier.get("expense").asLong()).isZero();
        assertThat(texts(earlier.get("entries"), "title")).containsExactly("이월");

        // 해를 고르지 않으면 한국 시간의 올해입니다. 내역이 있는 해와 올해가 최근 해부터 나옵니다.
        int thisYear = Year.now(ZoneId.of("Asia/Seoul")).getValue();
        JsonNode current = ledger(member, "");
        assertThat(current.get("year").asInt()).isEqualTo(thisYear);
        List<Integer> years = new ArrayList<>();
        current.get("years").forEach(node -> years.add(node.asInt()));
        assertThat(years).contains(2026, 2025, thisYear).isSortedAccordingTo((a, b) -> b - a).doesNotHaveDuplicates();
    }

    @Test void editingNeedsAReasonAndKeepsTheHistory() throws Exception {
        long id = create("2026-04-10", "EXPENSE", "악보 인쇄", 45_000);
        String changed = entry("2026-04-11", "EXPENSE", "악보 인쇄와 제본", 54_000, "영수증은 드라이브에 있습니다");

        assertThat(send(put("/api/v1/admin/ledger/" + id), treasurer, changed).getStatus()).isEqualTo(400);
        assertThat(send(put("/api/v1/admin/ledger/" + id), treasurer, withReason(changed, "  ")).getStatus()).isEqualTo(400);
        assertThat(ledger(member, "?year=2026").get("entries").get(0).get("amount").asLong()).isEqualTo(45_000);

        MockHttpServletResponse updated = send(put("/api/v1/admin/ledger/" + id), treasurer, withReason(changed, "제본비가 빠져 있었습니다"));
        assertThat(updated.getStatus()).isEqualTo(200);
        JsonNode entry = ledger(member, "?year=2026").get("entries").get(0);
        assertThat(entry.get("title").asString()).isEqualTo("악보 인쇄와 제본");
        assertThat(entry.get("amount").asLong()).isEqualTo(54_000);
        assertThat(entry.get("memo").asString()).isEqualTo("영수증은 드라이브에 있습니다");
        assertThat(entry.get("edited").asBoolean()).isTrue();
        assertThat(ledger(member, "?year=2026").get("balance").asLong()).isEqualTo(-54_000);

        // 기록은 일이 일어난 순서대로, 그 일이 끝난 뒤의 값을 담습니다. 일반 단원도 봅니다.
        JsonNode logs = history(id);
        assertThat(texts(logs, "action")).containsExactly("CREATE", "UPDATE");
        assertThat(logs.get(0).get("amount").asLong()).isEqualTo(45_000);
        assertThat(logs.get(0).get("title").asString()).isEqualTo("악보 인쇄");
        assertThat(logs.get(0).get("reason").isNull()).isTrue();
        assertThat(logs.get(1).get("amount").asLong()).isEqualTo(54_000);
        assertThat(logs.get(1).get("occurredOn").asString()).isEqualTo("2026-04-11");
        assertThat(logs.get(1).get("reason").asString()).isEqualTo("제본비가 빠져 있었습니다");
        assertThat(logs.get(1).get("actor").asString()).isEqualTo("김총무");
        assertThat(logs.get(1).get("at").asString()).isNotBlank();

        // 바뀐 것이 없으면 고친 기록을 남기지 않습니다.
        MockHttpServletResponse same = send(put("/api/v1/admin/ledger/" + id), treasurer, withReason(changed, "다시 저장"));
        assertThat(same.getStatus()).isEqualTo(400);
        assertThat(same.getContentAsString(StandardCharsets.UTF_8)).contains("LEDGER_ENTRY_UNCHANGED");
        assertThat(history(id)).hasSize(2);
    }

    @Test void deletedEntriesStayListedButLeaveTheTotals() throws Exception {
        long kept = create("2026-03-02", "INCOME", "1학기 회비", 300_000);
        long wrong = create("2026-03-05", "EXPENSE", "잘못 적은 지출", 70_000);

        assertThat(send(post("/api/v1/admin/ledger/" + wrong + "/delete"), treasurer, "{}").getStatus()).isEqualTo(400);
        assertThat(send(post("/api/v1/admin/ledger/" + wrong + "/delete"), treasurer, "{\"reason\":\"두 번 적었습니다\"}").getStatus()).isEqualTo(204);

        JsonNode year = ledger(member, "?year=2026");
        assertThat(year.get("balance").asLong()).isEqualTo(300_000);
        assertThat(year.get("expense").asLong()).isZero();
        assertThat(texts(year.get("entries"), "title")).containsExactly("잘못 적은 지출", "1학기 회비");
        assertThat(year.get("entries").get(0).get("deleted").asBoolean()).isTrue();
        assertThat(year.get("entries").get(1).get("deleted").asBoolean()).isFalse();

        JsonNode logs = history(wrong);
        assertThat(texts(logs, "action")).containsExactly("CREATE", "DELETE");
        assertThat(logs.get(1).get("reason").asString()).isEqualTo("두 번 적었습니다");
        assertThat(logs.get(1).get("actor").asString()).isEqualTo("김총무");

        // 지운 줄은 다시 지우거나 고칠 수 없습니다.
        MockHttpServletResponse again = send(post("/api/v1/admin/ledger/" + wrong + "/delete"), treasurer, "{\"reason\":\"다시\"}");
        assertThat(again.getStatus()).isEqualTo(409);
        assertThat(again.getContentAsString(StandardCharsets.UTF_8)).contains("LEDGER_ENTRY_DELETED");
        assertThat(send(put("/api/v1/admin/ledger/" + wrong), treasurer,
                withReason(entry("2026-03-05", "EXPENSE", "되살리기", 1_000, ""), "이유")).getStatus()).isEqualTo(409);
        assertThat(history(kept)).hasSize(1);
    }

    @Test void onlyTheTreasurerAndThePresidentWrite() throws Exception {
        String body = entry("2026-03-02", "INCOME", "1학기 회비", 300_000, "");
        for (String role : new String[] { "VICE_PRESIDENT", "SECTION_LEAD", "DEPARTMENT_HEAD" }) {
            assertThat(send(post("/api/v1/admin/ledger"), session(member(role, role)), body).getStatus()).as(role).isEqualTo(403);
        }
        assertThat(send(post("/api/v1/admin/ledger"), member, body).getStatus()).isEqualTo(403);
        assertThat(ledger(member, "?year=2026").get("entries")).isEmpty();

        MockHttpServletResponse created = send(post("/api/v1/admin/ledger"), session(member("단장", "PRESIDENT")), body);
        assertThat(created.getStatus()).isEqualTo(201);
        long id = mapper.readTree(created.getContentAsString(StandardCharsets.UTF_8)).get("id").asLong();

        MockHttpSession vice = session(member("부단장", "VICE_PRESIDENT"));
        assertThat(send(put("/api/v1/admin/ledger/" + id), vice, withReason(entry("2026-03-02", "INCOME", "고침", 1, ""), "이유")).getStatus()).isEqualTo(403);
        assertThat(send(post("/api/v1/admin/ledger/" + id + "/delete"), vice, "{\"reason\":\"이유\"}").getStatus()).isEqualTo(403);
        // 총무여도 CSRF 토큰 없이는 쓰지 못합니다.
        assertThat(mvc.perform(post("/api/v1/admin/ledger").session(treasurer).contentType("application/json").content(body))
                .andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(texts(ledger(member, "?year=2026").get("entries"), "title")).containsExactly("1학기 회비");
    }

    @Test void onlyActiveMembersAndSiteAdminsRead() throws Exception {
        long id = create("2026-03-02", "INCOME", "1학기 회비", 300_000);
        assertThat(status(get("/api/v1/ledger"), null)).isEqualTo(401);

        Member alumnus = member("졸업생", null);
        jdbc.update("UPDATE member SET member_type = 'OB' WHERE id = ?", alumnus.getId());
        MockHttpSession ob = session(alumnus);
        MockHttpServletResponse refused = mvc.perform(get("/api/v1/ledger").session(ob)).andReturn().getResponse();
        assertThat(refused.getStatus()).isEqualTo(403);
        assertThat(refused.getContentAsString(StandardCharsets.UTF_8)).contains("ACTIVE_MEMBER_REQUIRED").doesNotContain("1학기 회비");
        assertThat(status(get("/api/v1/ledger/" + id + "/history"), ob)).isEqualTo(403);

        Member applicant = member("신청자", null);
        jdbc.update("UPDATE member SET status = 'APPROVAL_PENDING' WHERE id = ?", applicant.getId());
        assertThat(status(get("/api/v1/ledger"), session(applicant))).isEqualTo(403);

        // 사이트 관리자는 단원 구분이 없어도 봅니다.
        Member admin = member("관리자", null);
        jdbc.update("UPDATE member SET admin = TRUE, member_type = NULL WHERE id = ?", admin.getId());
        assertThat(status(get("/api/v1/ledger"), session(members.findById(admin.getId()).orElseThrow()))).isEqualTo(200);
    }

    @Test void rejectsInvalidInput() throws Exception {
        int nextYear = Year.now(ZoneId.of("Asia/Seoul")).getValue() + 1;
        String[] invalid = {
                entry("2026-03-02", "INCOME", "회비", 0, ""),
                entry("2026-03-02", "INCOME", "회비", -5_000, ""),
                entry("2026-03-02", "INCOME", "회비", 1_000_000_001L, ""),
                entry("2026-03-02", "INCOME", "  ", 1_000, ""),
                entry("2026-03-02", "INCOME", "가".repeat(101), 1_000, ""),
                entry("2026-03-02", "INCOME", "회비", 1_000, "가".repeat(1001)),
                entry("2026-03-02", "GIFT", "회비", 1_000, ""),
                entry("2026-02-30", "INCOME", "회비", 1_000, ""),
                // 해를 잘못 친 날짜는 받지 않습니다. 2000년부터 내년까지만 받습니다.
                entry("0206-03-02", "INCOME", "회비", 1_000, ""),
                entry((nextYear + 1) + "-01-01", "INCOME", "회비", 1_000, ""),
        };
        for (String body : invalid) {
            assertThat(send(post("/api/v1/admin/ledger"), treasurer, body).getStatus()).as(body).isEqualTo(400);
        }
        assertThat(send(post("/api/v1/admin/ledger"), treasurer, entry(nextYear + "-12-31", "EXPENSE", "내년 지출", 1_000, "")).getStatus()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM ledger_entry", Long.class)).isEqualTo(1);

        assertThat(status(get("/api/v1/ledger/999999/history"), member)).isEqualTo(404);
        assertThat(send(put("/api/v1/admin/ledger/999999"), treasurer, withReason(entry("2026-03-02", "INCOME", "회비", 1_000, ""), "이유")).getStatus()).isEqualTo(404);
        assertThat(send(post("/api/v1/admin/ledger/999999/delete"), treasurer, "{\"reason\":\"이유\"}").getStatus()).isEqualTo(404);
        assertThat(status(get("/api/v1/ledger?year=1999"), member)).isEqualTo(400);
    }
}
