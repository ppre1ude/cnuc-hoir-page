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
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import kr.ac.jnu.choir.common.ApiException;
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
    @Autowired LedgerService ledgerService;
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

    // 고칠 때는 이유와 함께, 화면이 보여 준 판(version)을 보냅니다. 그사이 다른 사람이 고쳤으면 판이 달라 거절됩니다.
    private static String withReason(String entry, String reason, int version) {
        return entry.substring(0, entry.length() - 1) + ",\"reason\":\"" + reason + "\",\"version\":" + version + "}";
    }

    private static String removal(String reason, int version) {
        return "{\"reason\":\"" + reason + "\",\"version\":" + version + "}";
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
        assertThat(send(put("/api/v1/admin/ledger/" + id), treasurer, withReason(changed, "  ", 1)).getStatus()).isEqualTo(400);
        assertThat(ledger(member, "?year=2026").get("entries").get(0).get("amount").asLong()).isEqualTo(45_000);

        MockHttpServletResponse updated = send(put("/api/v1/admin/ledger/" + id), treasurer, withReason(changed, "제본비가 빠져 있었습니다", 1));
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
        MockHttpServletResponse same = send(put("/api/v1/admin/ledger/" + id), treasurer, withReason(changed, "다시 저장", 2));
        assertThat(same.getStatus()).isEqualTo(400);
        assertThat(same.getContentAsString(StandardCharsets.UTF_8)).contains("LEDGER_ENTRY_UNCHANGED");
        assertThat(history(id)).hasSize(2);
    }

    @Test void deletedEntriesStayListedButLeaveTheTotals() throws Exception {
        long kept = create("2026-03-02", "INCOME", "1학기 회비", 300_000);
        long wrong = create("2026-03-05", "EXPENSE", "잘못 적은 지출", 70_000);

        assertThat(send(post("/api/v1/admin/ledger/" + wrong + "/delete"), treasurer, "{}").getStatus()).isEqualTo(400);
        assertThat(send(post("/api/v1/admin/ledger/" + wrong + "/delete"), treasurer, removal("두 번 적었습니다", 1)).getStatus()).isEqualTo(204);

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
        MockHttpServletResponse again = send(post("/api/v1/admin/ledger/" + wrong + "/delete"), treasurer, removal("다시", 2));
        assertThat(again.getStatus()).isEqualTo(409);
        assertThat(again.getContentAsString(StandardCharsets.UTF_8)).contains("LEDGER_ENTRY_DELETED");
        assertThat(send(put("/api/v1/admin/ledger/" + wrong), treasurer,
                withReason(entry("2026-03-05", "EXPENSE", "되살리기", 1_000, ""), "이유", 2)).getStatus()).isEqualTo(409);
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
        assertThat(send(put("/api/v1/admin/ledger/" + id), vice, withReason(entry("2026-03-02", "INCOME", "고침", 1, ""), "이유", 1)).getStatus()).isEqualTo(403);
        assertThat(send(post("/api/v1/admin/ledger/" + id + "/delete"), vice, removal("이유", 1)).getStatus()).isEqualTo(403);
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
        assertThat(send(put("/api/v1/admin/ledger/999999"), treasurer, withReason(entry("2026-03-02", "INCOME", "회비", 1_000, ""), "이유", 1)).getStatus()).isEqualTo(404);
        assertThat(send(post("/api/v1/admin/ledger/999999/delete"), treasurer, removal("이유", 1)).getStatus()).isEqualTo(404);
        assertThat(status(get("/api/v1/ledger?year=1999"), member)).isEqualTo(400);
    }

    // 해를 옮기는 고치기를 받으면 그 줄이 원래 해의 표와 합계에서 표시 없이 빠집니다. 지우고 새로 적게 해서 원래 해에 삭제됨 줄이 남게 합니다.
    @Test void editingCannotMoveAnEntryToAnotherYear() throws Exception {
        long id = create("2026-11-10", "EXPENSE", "대관료", 300_000);
        MockHttpServletResponse moved = send(put("/api/v1/admin/ledger/" + id), treasurer,
                withReason(entry("2025-11-10", "EXPENSE", "대관료", 300_000, ""), "날짜를 잘못 적었습니다", 1));
        assertThat(moved.getStatus()).isEqualTo(400);
        assertThat(moved.getContentAsString(StandardCharsets.UTF_8)).contains("LEDGER_YEAR_CHANGED");
        JsonNode year = ledger(member, "?year=2026");
        assertThat(year.get("expense").asLong()).isEqualTo(300_000);
        assertThat(year.get("entries").get(0).get("occurredOn").asString()).isEqualTo("2026-11-10");
        assertThat(ledger(member, "?year=2025").get("entries")).isEmpty();
        assertThat(history(id)).hasSize(1);

        // 같은 해 안에서는 날짜를 고칠 수 있습니다.
        assertThat(send(put("/api/v1/admin/ledger/" + id), treasurer,
                withReason(entry("2026-12-01", "EXPENSE", "대관료", 300_000, ""), "날짜를 잘못 적었습니다", 1)).getStatus()).isEqualTo(200);
        assertThat(ledger(member, "?year=2026").get("entries").get(0).get("occurredOn").asString()).isEqualTo("2026-12-01");
    }

    // 낡은 화면에서 고치면 다른 사람이 방금 고친 값을 조용히 되돌리게 됩니다. 화면이 본 판과 지금의 판이 다르면 거절합니다.
    @Test void staleEditsAndDeletesAreRefused() throws Exception {
        long id = create("2026-04-10", "EXPENSE", "악보 인쇄", 45_000);
        assertThat(ledger(member, "?year=2026").get("entries").get(0).get("version").asInt()).isEqualTo(1);

        // 단장이 금액을 고칩니다.
        MockHttpServletResponse first = send(put("/api/v1/admin/ledger/" + id), session(member("위단장", "PRESIDENT")),
                withReason(entry("2026-04-10", "EXPENSE", "악보 인쇄", 54_000, ""), "제본비가 빠져 있었습니다", 1));
        assertThat(first.getStatus()).isEqualTo(200);
        assertThat(mapper.readTree(first.getContentAsString(StandardCharsets.UTF_8)).get("version").asInt()).isEqualTo(2);

        // 그 전에 표를 열어 둔 총무가 메모만 고쳐 저장합니다. 받아 둔 옛 금액이 함께 가므로 받지 않습니다.
        MockHttpServletResponse stale = send(put("/api/v1/admin/ledger/" + id), treasurer,
                withReason(entry("2026-04-10", "EXPENSE", "악보 인쇄", 45_000, "영수증 있음"), "메모 추가", 1));
        assertThat(stale.getStatus()).isEqualTo(409);
        assertThat(stale.getContentAsString(StandardCharsets.UTF_8)).contains("LEDGER_ENTRY_CHANGED");
        MockHttpServletResponse staleDelete = send(post("/api/v1/admin/ledger/" + id + "/delete"), treasurer, removal("두 번 적었습니다", 1));
        assertThat(staleDelete.getStatus()).isEqualTo(409);
        assertThat(staleDelete.getContentAsString(StandardCharsets.UTF_8)).contains("LEDGER_ENTRY_CHANGED");

        JsonNode kept = ledger(member, "?year=2026").get("entries").get(0);
        assertThat(kept.get("amount").asLong()).isEqualTo(54_000);
        assertThat(kept.get("memo").asString()).isEmpty();
        assertThat(kept.get("deleted").asBoolean()).isFalse();
        assertThat(texts(history(id), "action")).containsExactly("CREATE", "UPDATE");

        // 판을 보내지 않은 요청은 받지 않고, 지금의 판을 보내면 됩니다.
        assertThat(send(post("/api/v1/admin/ledger/" + id + "/delete"), treasurer, "{\"reason\":\"이유\"}").getStatus()).isEqualTo(400);
        assertThat(send(put("/api/v1/admin/ledger/" + id), treasurer,
                withReason(entry("2026-04-10", "EXPENSE", "악보 인쇄", 54_000, "영수증 있음"), "메모 추가", 2)).getStatus()).isEqualTo(200);
        assertThat(send(post("/api/v1/admin/ledger/" + id + "/delete"), treasurer, removal("두 번 적었습니다", 3)).getStatus()).isEqualTo(204);
    }

    // 같은 줄을 한 사람은 고치고 한 사람은 지우려고 동시에 눌러도, 먼저 닿은 한쪽만 되고 기록은 그 한 줄만 남습니다.
    @Test void simultaneousEditAndDeleteLetOnlyOneThrough() throws Exception {
        Member president = member("위단장", "PRESIDENT");
        Member treasurerMember = member("박총무", "TREASURER");
        for (int round = 0; round < 5; round++) {
            long id = create("2026-05-0" + (round + 1), "EXPENSE", "간식 " + round, 10_000);
            CountDownLatch start = new CountDownLatch(1);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            Future<Boolean> edit = pool.submit(() -> {
                start.await();
                try {
                    ledgerService.update(id, java.time.LocalDate.parse("2026-05-10"), LedgerService.Kind.EXPENSE, "간식", 12_000, "", "금액 정정", 1, president);
                    return true;
                } catch (ApiException refused) {
                    return false;
                }
            });
            Future<Boolean> removal = pool.submit(() -> {
                start.await();
                try {
                    ledgerService.delete(id, "두 번 적음", 1, treasurerMember);
                    return true;
                } catch (ApiException refused) {
                    return false;
                }
            });
            start.countDown();
            boolean edited = edit.get(20, TimeUnit.SECONDS);
            boolean removed = removal.get(20, TimeUnit.SECONDS);
            pool.shutdown();
            assertThat(edited ^ removed).as("round " + round).isTrue();
            assertThat(texts(history(id), "action")).as("round " + round).containsExactly("CREATE", edited ? "UPDATE" : "DELETE");
        }
    }

    // 다른 연결이 잠금 앞에서 멈출 때까지 기다립니다.
    private void awaitBlocked() throws Exception {
        for (int tries = 0; tries < 400; tries++) {
            if (jdbc.queryForObject("SELECT COUNT(*) FROM pg_locks WHERE NOT granted", Integer.class) > 0) return;
            Thread.sleep(25);
        }
        throw new AssertionError("읽는 요청이 잠금 앞에서 멈추지 않았습니다.");
    }

    // 잔액, 해 목록, 줄 목록은 문장 셋으로 읽습니다. 읽는 사이에 다른 사람의 줄이 들어와도 한 응답은 같은 순간의 장부여야 합니다.
    // 그렇지 않으면 새 줄이 목록과 수입 합계에는 있고 잔액에는 없는 응답이 나갑니다.
    @Test void aReadShowsOneMomentEvenWhenAnEntryLandsMidway() throws Exception {
        create("2026-03-02", "INCOME", "1학기 회비", 5_000);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try (Connection writer = DriverManager.getConnection(database.getJdbcUrl(), database.getUsername(), database.getPassword());
                Statement statement = writer.createStatement()) {
            writer.setAutoCommit(false);
            // 줄 목록을 읽는 마지막 문장만 이 잠금 앞에서 멈춥니다. 잔액과 해 목록을 읽는 앞의 두 문장은 기록 표를 보지 않습니다.
            statement.execute("LOCK TABLE ledger_entry_log IN ACCESS EXCLUSIVE MODE");
            Future<JsonNode> reading = pool.submit(() -> ledger(member, "?year=2026"));
            awaitBlocked();
            statement.execute("INSERT INTO ledger_entry (occurred_on,kind,title,amount,memo,created_by_member_id,created_at,updated_at) "
                    + "SELECT DATE '2026-03-03','INCOME','후원금',1000,'',created_by_member_id,created_at,updated_at FROM ledger_entry");
            writer.commit();

            JsonNode read = reading.get(20, TimeUnit.SECONDS);
            assertThat(read.get("balance").asLong()).isEqualTo(read.get("income").asLong() - read.get("expense").asLong());
            assertThat(read.get("entries")).hasSize(1);
        } finally {
            pool.shutdownNow();
        }
        // 다음에 읽으면 새 줄까지 보입니다.
        JsonNode after = ledger(member, "?year=2026");
        assertThat(after.get("balance").asLong()).isEqualTo(6_000);
        assertThat(after.get("entries")).hasSize(2);
    }
}
