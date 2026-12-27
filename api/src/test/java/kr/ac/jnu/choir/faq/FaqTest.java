package kr.ac.jnu.choir.faq;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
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

@SpringBootTest
@Testcontainers
class FaqTest {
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
    MockMvc mvc;
    MockHttpSession staff;

    @BeforeEach void setup() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM faq");
        staff = session(member("운영진", true));
    }

    // 직책이 있는 활동 단원은 운영진입니다. 직책이 없으면 일반 단원입니다.
    private Member member(String name, boolean staffRole) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", name, "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = 'APPROVED', member_type = 'ACTIVE', email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?", member.getId());
        if (staffRole) {
            jdbc.update("INSERT INTO member_role (member_id, role, part, assigned_by_member_id, assigned_at) VALUES (?, 'SECTION_LEAD', 'ALTO', ?, CURRENT_TIMESTAMP(6))",
                    member.getId(), member.getId());
        }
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

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, MockHttpSession session, String json) throws Exception {
        request.session(session).header("X-CSRF-TOKEN", csrf(session));
        if (json != null) request.contentType("application/json").content(json);
        return mvc.perform(request).andReturn().getResponse();
    }

    private static String input(String question, String answer, boolean published) {
        return "{\"question\":\"" + question + "\",\"answer\":\"" + answer + "\",\"published\":" + published + "}";
    }

    private long create(String question, boolean published) throws Exception {
        MockHttpServletResponse response = send(post("/api/v1/admin/faqs"), staff, input(question, question + "의 답", published));
        assertThat(response.getStatus()).isEqualTo(201);
        return Long.parseLong(response.getContentAsString(StandardCharsets.UTF_8).split("\"id\":", 2)[1].split("[,}]", 2)[0]);
    }

    private String publicList() throws Exception {
        MockHttpServletResponse response = mvc.perform(get("/api/v1/public/faqs")).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    private String adminList() throws Exception {
        return mvc.perform(get("/api/v1/admin/faqs").session(staff)).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    @Test void anyoneReadsPublishedQuestionsInTheChosenOrder() throws Exception {
        long eligibility = create("지원 자격이 있나요?", true);
        long draft = create("아직 쓰는 질문", false);
        long dues = create("회비가 있나요?", true);
        String list = publicList();
        assertThat(list).contains("지원 자격이 있나요?", "지원 자격이 있나요?의 답", "회비가 있나요?").doesNotContain("아직 쓰는 질문");
        // 공개 응답에는 상태나 쓴 사람이 실리지 않습니다.
        assertThat(list).doesNotContain("published", "updatedBy", "운영진");
        assertThat(list.indexOf("지원 자격")).isLessThan(list.indexOf("회비가"));

        assertThat(send(put("/api/v1/admin/faqs/order"), staff, "{\"ids\":[" + dues + "," + draft + "," + eligibility + "]}").getStatus()).isEqualTo(204);
        String reordered = publicList();
        assertThat(reordered.indexOf("회비가")).isLessThan(reordered.indexOf("지원 자격"));
    }

    @Test void staffWriteEditAndDeleteQuestions() throws Exception {
        long id = create("연습은 언제 하나요?", false);
        assertThat(adminList()).contains("연습은 언제 하나요?", "\"published\":false", "\"updatedBy\":\"운영진\"");
        assertThat(publicList()).isEqualTo("[]");

        MockHttpServletResponse updated = send(put("/api/v1/admin/faqs/" + id), staff, input("연습 시간이 궁금해요", "고친 답", true));
        assertThat(updated.getStatus()).isEqualTo(200);
        assertThat(publicList()).contains("연습 시간이 궁금해요", "고친 답").doesNotContain("연습은 언제 하나요?");

        assertThat(send(delete("/api/v1/admin/faqs/" + id), staff, null).getStatus()).isEqualTo(204);
        assertThat(adminList()).isEqualTo("[]");
        assertThat(send(delete("/api/v1/admin/faqs/" + id), staff, null).getStatus()).isEqualTo(404);
        assertThat(send(put("/api/v1/admin/faqs/" + id), staff, input("없는 질문", "답", true)).getStatus()).isEqualTo(404);
    }

    @Test void onlyStaffManageQuestions() throws Exception {
        assertThat(mvc.perform(get("/api/v1/admin/faqs")).andReturn().getResponse().getStatus()).isEqualTo(401);
        MockHttpSession ordinary = session(member("단원", false));
        assertThat(mvc.perform(get("/api/v1/admin/faqs").session(ordinary)).andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(send(post("/api/v1/admin/faqs"), ordinary, input("질문", "답", true)).getStatus()).isEqualTo(403);
        // 운영진이어도 CSRF 토큰 없이는 쓰지 못합니다.
        assertThat(mvc.perform(post("/api/v1/admin/faqs").session(staff).contentType("application/json")
                .content(input("질문", "답", true))).andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(publicList()).isEqualTo("[]");
    }

    @Test void orderMustNameEveryQuestionExactlyOnce() throws Exception {
        long first = create("첫 질문", true);
        long second = create("둘째 질문", true);
        for (String ids : new String[] { "[" + first + "]", "[" + first + "," + second + ",999999]", "[" + first + "," + first + "]" }) {
            MockHttpServletResponse response = send(put("/api/v1/admin/faqs/order"), staff, "{\"ids\":" + ids + "}");
            assertThat(response.getStatus()).as(ids).isEqualTo(409);
            assertThat(response.getContentAsString(StandardCharsets.UTF_8)).contains("FAQ_ORDER_CHANGED");
        }
        String list = publicList();
        assertThat(list.indexOf("첫 질문")).isLessThan(list.indexOf("둘째 질문"));
    }

    // 질문을 만드는 데 개수 한도가 없으니 순서 바꾸기에도 한도를 두지 않습니다. 어떤 개수를 넘긴 뒤로 순서를 영영 못 바꾸면 안 됩니다.
    @Test void reordersHoweverManyQuestionsThereAre() throws Exception {
        Object author = staff.getAttribute("memberId");
        for (int index = 1; index <= 501; index++) {
            jdbc.update("INSERT INTO faq (question,answer,published,sort_order,updated_by_member_id,created_at,updated_at) "
                    + "VALUES (?,?,FALSE,?,?,CURRENT_TIMESTAMP(6),CURRENT_TIMESTAMP(6))", "질문 " + index, "답", index, author);
        }
        List<Long> reversed = jdbc.queryForList("SELECT id FROM faq ORDER BY sort_order DESC", Long.class);

        assertThat(send(put("/api/v1/admin/faqs/order"), staff, "{\"ids\":" + reversed + "}").getStatus()).isEqualTo(204);
        assertThat(jdbc.queryForList("SELECT id FROM faq ORDER BY sort_order", Long.class)).isEqualTo(reversed);
    }

    @Test void rejectsBlankOrTooLongInput() throws Exception {
        assertThat(send(post("/api/v1/admin/faqs"), staff, input("  ", "답", true)).getStatus()).isEqualTo(400);
        assertThat(send(post("/api/v1/admin/faqs"), staff, input("질문", " ", true)).getStatus()).isEqualTo(400);
        assertThat(send(post("/api/v1/admin/faqs"), staff, input("가".repeat(201), "답", true)).getStatus()).isEqualTo(400);
        assertThat(send(post("/api/v1/admin/faqs"), staff, input("질문", "가".repeat(5001), true)).getStatus()).isEqualTo(400);
        assertThat(adminList()).isEqualTo("[]");
    }
}
