package kr.ac.jnu.choir.supply;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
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
class SupplyTest {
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
    @Autowired SupplyService supplies;
    MockMvc mvc;
    MockHttpSession manager;
    Member hanbyeol;
    Member eunsol;

    @BeforeEach void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM supply_loan");
        jdbc.update("DELETE FROM supply_item");
        manager = session(member("비품계", "DEPARTMENT_MEMBER", "MANAGEMENT", "SUPPLIES"));
        hanbyeol = member("한별", null, null, null);
        eunsol = member("은솔", null, null, null);
    }

    // role이 null이면 직책 없는 활동 단원입니다.
    private Member member(String name, String role, String department, String unit) {
        Member saved = members.save(new Member(UUID.randomUUID() + "@example.org", name, "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = 'APPROVED', member_type = 'ACTIVE', email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?", saved.getId());
        if (role != null) {
            jdbc.update("INSERT INTO member_role (member_id, role, department, unit, part, assigned_by_member_id, assigned_at) "
                    + "VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(6))",
                    saved.getId(), role, department, unit, role.equals("SECTION_LEAD") ? "ALTO" : null, saved.getId());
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

    private static String item(String name, String note, int quantity) {
        return "{\"name\":\"" + name + "\",\"note\":\"" + note + "\",\"quantity\":" + quantity + "}";
    }

    private long create(String name, int quantity) throws Exception {
        MockHttpServletResponse response = send(post("/api/v1/admin/supplies"), manager, item(name, "", quantity));
        assertThat(response.getStatus()).isEqualTo(201);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).get("id").asLong();
    }

    private JsonNode list(MockHttpSession session) throws Exception {
        MockHttpServletResponse response = mvc.perform(get("/api/v1/supplies").session(session)).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8));
    }

    private MockHttpServletResponse borrow(long itemId, Member member) throws Exception {
        return send(post("/api/v1/supplies/" + itemId + "/loans"), session(member), null);
    }

    private long borrowed(long itemId, Member member) throws Exception {
        MockHttpServletResponse response = borrow(itemId, member);
        assertThat(response.getStatus()).isEqualTo(201);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).get("id").asLong();
    }

    private MockHttpServletResponse giveBack(long loanId, MockHttpSession session) throws Exception {
        return send(post("/api/v1/supplies/loans/" + loanId + "/return"), session, null);
    }

    private static String code(MockHttpServletResponse response) throws Exception {
        return response.getStatus() + " " + response.getContentAsString(StandardCharsets.UTF_8);
    }

    @Test void membersBorrowAndReturnWithinTheQuantity() throws Exception {
        long stand = create("보면대", 2);
        Member doyun = member("도윤", null, null, null);

        long first = borrowed(stand, hanbyeol);
        JsonNode item = list(session(hanbyeol)).get(0);
        assertThat(item.get("name").asString()).isEqualTo("보면대");
        assertThat(item.get("quantity").asInt()).isEqualTo(2);
        assertThat(item.get("available").asInt()).isEqualTo(1);
        assertThat(item.get("loans")).hasSize(1);
        assertThat(item.get("loans").get(0).get("id").asLong()).isEqualTo(first);
        assertThat(item.get("loans").get(0).get("memberName").asString()).isEqualTo("한별");
        assertThat(item.get("loans").get(0).get("borrowedAt").asString()).isNotBlank();
        // 내 대여인지는 보는 사람마다 다릅니다.
        assertThat(item.get("loans").get(0).get("mine").asBoolean()).isTrue();
        assertThat(list(session(eunsol)).get(0).get("loans").get(0).get("mine").asBoolean()).isFalse();

        // 같은 비품을 한 사람이 두 개 빌릴 수 없습니다.
        assertThat(code(borrow(stand, hanbyeol))).startsWith("409").contains("SUPPLY_ALREADY_BORROWED");
        borrowed(stand, eunsol);
        assertThat(code(borrow(stand, doyun))).startsWith("409").contains("SUPPLY_UNAVAILABLE");
        assertThat(list(session(doyun)).get(0).get("available").asInt()).isZero();

        assertThat(giveBack(first, session(hanbyeol)).getStatus()).isEqualTo(204);
        assertThat(list(session(doyun)).get(0).get("available").asInt()).isEqualTo(1);
        assertThat(code(giveBack(first, session(hanbyeol)))).startsWith("409").contains("LOAN_ALREADY_RETURNED");
        // 반납한 뒤에는 같은 비품을 다시 빌릴 수 있습니다. 지난 대여가 표에 남아 있어도 막지 않습니다.
        long again = borrowed(stand, hanbyeol);
        assertThat(again).isNotEqualTo(first);
        assertThat(code(borrow(stand, doyun))).startsWith("409").contains("SUPPLY_UNAVAILABLE");
        assertThat(giveBack(again, session(hanbyeol)).getStatus()).isEqualTo(204);
        borrowed(stand, doyun);
        long other = create("튜너", 1);
        borrowed(other, hanbyeol);
        List<String> names = new ArrayList<>();
        list(session(hanbyeol)).forEach(node -> names.add(node.get("name").asString()));
        assertThat(names).containsExactly("보면대", "튜너");
    }

    @Test void onlyTheBorrowerOrAManagerReturns() throws Exception {
        long stand = create("보면대", 3);
        long loan = borrowed(stand, hanbyeol);

        assertThat(giveBack(loan, session(eunsol)).getStatus()).isEqualTo(403);
        assertThat(list(session(eunsol)).get(0).get("available").asInt()).isEqualTo(2);

        // 비품 담당은 반납을 잊은 대여를 대신 정리합니다.
        assertThat(giveBack(loan, manager).getStatus()).isEqualTo(204);
        assertThat(list(session(eunsol)).get(0).get("loans")).isEmpty();
        assertThat(jdbc.queryForObject("SELECT returned_by_member_id IS NOT NULL AND returned_by_member_id <> member_id FROM supply_loan WHERE id = ?",
                Boolean.class, loan)).isTrue();
        assertThat(giveBack(999_999, manager).getStatus()).isEqualTo(404);
        // CSRF 토큰 없이는 빌리지 못합니다.
        assertThat(mvc.perform(post("/api/v1/supplies/" + stand + "/loans").session(session(eunsol))).andReturn().getResponse().getStatus()).isEqualTo(403);
    }

    // 마지막 하나를 두 사람이 동시에 눌러도 한 사람만 빌립니다.
    @Test void theLastOneGoesToOnlyOneOfTwoSimultaneousBorrowers() throws Exception {
        for (int round = 0; round < 5; round++) {
            long stand = create("보면대 " + round, 1);
            CountDownLatch start = new CountDownLatch(1);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            List<Future<Boolean>> results = new ArrayList<>();
            for (Member member : List.of(hanbyeol, eunsol)) {
                results.add(pool.submit(() -> {
                    start.await();
                    try {
                        supplies.borrow(stand, member);
                        return true;
                    } catch (ApiException refused) {
                        return false;
                    }
                }));
            }
            start.countDown();
            int succeeded = 0;
            for (Future<Boolean> result : results) if (result.get(20, TimeUnit.SECONDS)) succeeded++;
            pool.shutdown();
            assertThat(succeeded).as("round " + round).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM supply_loan WHERE item_id = ? AND returned_at IS NULL", Long.class, stand)).isEqualTo(1);
        }
    }

    @Test void managersAddEditAndRemoveItems() throws Exception {
        long stand = create("보면대", 3);
        MockHttpServletResponse updated = send(put("/api/v1/admin/supplies/" + stand), manager, item("접이식 보면대", "동아리방 캐비닛 아래 칸", 5));
        assertThat(updated.getStatus()).isEqualTo(200);
        JsonNode item = list(session(hanbyeol)).get(0);
        assertThat(item.get("name").asString()).isEqualTo("접이식 보면대");
        assertThat(item.get("note").asString()).isEqualTo("동아리방 캐비닛 아래 칸");
        assertThat(item.get("quantity").asInt()).isEqualTo(5);
        assertThat(item.get("available").asInt()).isEqualTo(5);

        long first = borrowed(stand, hanbyeol);
        long second = borrowed(stand, eunsol);
        // 빌려 간 수보다 적게 줄일 수 없고, 빌려 간 사람이 있으면 지울 수 없습니다.
        assertThat(code(send(put("/api/v1/admin/supplies/" + stand), manager, item("접이식 보면대", "", 1)))).startsWith("409").contains("SUPPLY_QUANTITY_BELOW_LOANS");
        assertThat(send(put("/api/v1/admin/supplies/" + stand), manager, item("접이식 보면대", "", 2)).getStatus()).isEqualTo(200);
        assertThat(code(send(delete("/api/v1/admin/supplies/" + stand), manager, null))).startsWith("409").contains("SUPPLY_ON_LOAN");
        assertThat(list(session(hanbyeol))).hasSize(1);

        assertThat(giveBack(first, session(hanbyeol)).getStatus()).isEqualTo(204);
        assertThat(giveBack(second, manager).getStatus()).isEqualTo(204);
        assertThat(send(delete("/api/v1/admin/supplies/" + stand), manager, null).getStatus()).isEqualTo(204);
        assertThat(list(session(hanbyeol))).isEmpty();
        // 지운 비품은 빌리거나 고칠 수 없지만 대여 기록은 남습니다.
        assertThat(borrow(stand, hanbyeol).getStatus()).isEqualTo(404);
        assertThat(send(put("/api/v1/admin/supplies/" + stand), manager, item("되살리기", "", 1)).getStatus()).isEqualTo(404);
        assertThat(send(delete("/api/v1/admin/supplies/" + stand), manager, null).getStatus()).isEqualTo(404);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM supply_loan WHERE item_id = ?", Long.class, stand)).isEqualTo(2);
        assertThat(borrow(999_999, hanbyeol).getStatus()).isEqualTo(404);
    }

    @Test void managingFollowsDepartmentAndUnit() throws Exception {
        String body = item("보면대", "", 1);
        MockHttpSession[] allowed = {
                session(member("관리부 부장", "DEPARTMENT_HEAD", "MANAGEMENT", null)),
                session(member("총무", "TREASURER", null, null)),
                session(member("부단장", "VICE_PRESIDENT", null, null)),
        };
        for (MockHttpSession session : allowed) {
            assertThat(send(post("/api/v1/admin/supplies"), session, body).getStatus()).isEqualTo(201);
        }
        MockHttpSession[] refused = {
                session(member("기획홍보부 부장", "DEPARTMENT_HEAD", "PLANNING_PR", null)),
                session(member("악보계", "DEPARTMENT_MEMBER", "MANAGEMENT", "SCORES")),
                session(member("수석", "SECTION_LEAD", null, null)),
                session(hanbyeol),
        };
        long stand = create("튜너", 1);
        long loan = borrowed(stand, eunsol);
        for (MockHttpSession session : refused) {
            assertThat(send(post("/api/v1/admin/supplies"), session, body).getStatus()).isEqualTo(403);
            assertThat(send(put("/api/v1/admin/supplies/" + stand), session, body).getStatus()).isEqualTo(403);
            assertThat(send(delete("/api/v1/admin/supplies/" + stand), session, null).getStatus()).isEqualTo(403);
            assertThat(giveBack(loan, session).getStatus()).isEqualTo(403);
        }
        assertThat(list(session(hanbyeol))).hasSize(4);
    }

    @Test void onlyActiveMembersUseSupplies() throws Exception {
        long stand = create("보면대", 1);
        assertThat(mvc.perform(get("/api/v1/supplies")).andReturn().getResponse().getStatus()).isEqualTo(401);

        Member alumnus = member("졸업생", null, null, null);
        jdbc.update("UPDATE member SET member_type = 'OB' WHERE id = ?", alumnus.getId());
        MockHttpServletResponse refused = mvc.perform(get("/api/v1/supplies").session(session(alumnus))).andReturn().getResponse();
        assertThat(code(refused)).startsWith("403").contains("ACTIVE_MEMBER_REQUIRED").doesNotContain("보면대");
        assertThat(borrow(stand, alumnus).getStatus()).isEqualTo(403);
        assertThat(list(session(hanbyeol)).get(0).get("available").asInt()).isEqualTo(1);
    }

    @Test void rejectsInvalidItems() throws Exception {
        String[] invalid = { item("  ", "", 1), item("가".repeat(61), "", 1), item("보면대", "가".repeat(301), 1), item("보면대", "", 0),
                item("보면대", "", 1000), "{\"name\":\"보면대\",\"note\":\"\"}" };
        for (String body : invalid) {
            assertThat(send(post("/api/v1/admin/supplies"), manager, body).getStatus()).as(body).isEqualTo(400);
        }
        assertThat(list(session(hanbyeol))).isEmpty();
    }

    // 빌린 채 OB가 된 단원은 포털에서 직접 반납하지 못합니다. 대여는 열린 채 수량을 차지하고, 비품 담당이 대신 닫습니다.
    @Test void aBorrowerWhoBecameAlumnusNeedsAManagerToReturn() throws Exception {
        long stand = create("보면대", 1);
        long loan = borrowed(stand, hanbyeol);
        jdbc.update("UPDATE member SET member_type = 'OB' WHERE id = ?", hanbyeol.getId());

        assertThat(code(giveBack(loan, session(hanbyeol)))).startsWith("403").contains("ACTIVE_MEMBER_REQUIRED");
        JsonNode item = list(session(eunsol)).get(0);
        assertThat(item.get("available").asInt()).isZero();
        assertThat(item.get("loans").get(0).get("memberName").asString()).isEqualTo("한별");

        assertThat(giveBack(loan, manager).getStatus()).isEqualTo(204);
        assertThat(list(session(eunsol)).get(0).get("available").asInt()).isEqualTo(1);
    }

    // 다른 연결이 잠금 앞에서 멈출 때까지 기다립니다.
    private void awaitBlocked() throws Exception {
        for (int tries = 0; tries < 400; tries++) {
            if (jdbc.queryForObject("SELECT COUNT(*) FROM pg_locks WHERE NOT granted", Integer.class) > 0) return;
            Thread.sleep(25);
        }
        throw new AssertionError("읽는 요청이 잠금 앞에서 멈추지 않았습니다.");
    }

    // 대여 목록과 비품 수량은 문장 둘로 읽습니다. 그 사이에 반납과 수량 변경이 끝나도 한 응답은 같은 순간의 목록이어야 합니다.
    // 그렇지 않으면 반납한 대여가 아직 열린 것으로 보이고 남은 수량이 0보다 작게 나갑니다.
    @Test void aReadShowsOneMomentEvenWhenAReturnLandsMidway() throws Exception {
        long stand = create("보면대", 2);
        long first = borrowed(stand, hanbyeol);
        borrowed(stand, eunsol);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try (Connection writer = DriverManager.getConnection(database.getJdbcUrl(), database.getUsername(), database.getPassword());
                Statement statement = writer.createStatement()) {
            writer.setAutoCommit(false);
            // 수량을 읽는 둘째 문장만 이 잠금 앞에서 멈춥니다. 대여를 읽는 첫 문장은 비품 표를 보지 않습니다.
            statement.execute("LOCK TABLE supply_item IN ACCESS EXCLUSIVE MODE");
            Future<JsonNode> reading = pool.submit(() -> list(manager));
            awaitBlocked();
            statement.execute("UPDATE supply_loan SET returned_at = CURRENT_TIMESTAMP(6), returned_by_member_id = member_id WHERE id = " + first);
            statement.execute("UPDATE supply_item SET quantity = 1 WHERE id = " + stand);
            writer.commit();

            JsonNode item = reading.get(20, TimeUnit.SECONDS).get(0);
            assertThat(item.get("quantity").asInt()).isEqualTo(2);
            assertThat(item.get("loans")).hasSize(2);
            assertThat(item.get("available").asInt()).isZero();
        } finally {
            pool.shutdownNow();
        }
        // 다음에 읽으면 반납과 줄인 수량이 함께 보입니다.
        JsonNode after = list(manager).get(0);
        assertThat(after.get("quantity").asInt()).isEqualTo(1);
        assertThat(after.get("loans")).hasSize(1);
        assertThat(after.get("available").asInt()).isZero();
    }
}
