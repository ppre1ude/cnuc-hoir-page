package kr.ac.jnu.choir.recruit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import kr.ac.jnu.choir.auth.GoogleIdentityVerifier;
import kr.ac.jnu.choir.auth.GoogleIdentityVerifier.GoogleIdentity;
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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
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
class RecruitmentFlowTest {
    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
    }

    private static final Duration DAY = Duration.ofDays(1);
    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @MockitoBean GoogleIdentityVerifier google;
    // 평소에는 진짜 그대로 돕니다. 저장 직후 모집이 내려간 순간을 만들 때만 답을 바꿉니다.
    @MockitoSpyBean RecruitmentService recruitments;
    MockMvc mvc;
    MockHttpSession staff;
    Instant now;

    @BeforeEach void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        jdbc.update("DELETE FROM recruit_application");
        jdbc.update("DELETE FROM recruitment");
        staff = session(member("부단장", "VICE_PRESIDENT", false));
        now = Instant.now();
    }

    // role이 null이면 직책 없는 활동 단원입니다.
    private Member member(String name, String role, boolean siteAdmin) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", name, "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = 'APPROVED', member_type = 'ACTIVE', admin = ?, email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
                siteAdmin, member.getId());
        if (role != null) {
            jdbc.update("INSERT INTO member_role (member_id, role, assigned_by_member_id, assigned_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP(6))",
                    member.getId(), role, member.getId());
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
        return mapper.readTree(mvc.perform(get("/api/v1/auth/csrf").session(session)).andReturn().getResponse()
                .getContentAsString()).get("token").asText();
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, MockHttpSession session, String json) throws Exception {
        request.session(session).header("X-CSRF-TOKEN", csrf(session));
        if (json != null) request.contentType("application/json").content(json);
        return mvc.perform(request).andReturn().getResponse();
    }

    private JsonNode json(MockHttpServletResponse response) throws Exception {
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8));
    }

    private JsonNode read(String path, MockHttpSession session) throws Exception {
        var request = get(path);
        if (session != null) request.session(session);
        MockHttpServletResponse response = mvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(path).isEqualTo(200);
        return json(response);
    }

    private int status(String path, MockHttpSession session) throws Exception {
        var request = get(path);
        if (session != null) request.session(session);
        return mvc.perform(request).andReturn().getResponse().getStatus();
    }

    private String recruitment(String title, Instant opensAt, Instant closesAt, boolean published, List<String> questions) {
        return mapper.writeValueAsString(mapper.createObjectNode().put("title", title).put("opensAt", opensAt.toString())
                .put("closesAt", closesAt.toString()).put("intro", title + " 안내").put("privacyNotice", "수집 항목 안내")
                .put("firstPassNotice", "면접 안내").put("acceptNotice", "첫 연습 안내").put("rejectNotice", "")
                .put("published", published).set("questions", mapper.valueToTree(questions)));
    }

    private long create(String title, Instant opensAt, Instant closesAt, boolean published, String... questions) throws Exception {
        MockHttpServletResponse response = send(post("/api/v1/admin/recruitments"), staff,
                recruitment(title, opensAt, closesAt, published, List.of(questions)));
        assertThat(response.getStatus()).isEqualTo(201);
        return json(response).get("id").asLong();
    }

    private long open(String... questions) throws Exception {
        return create("6기 단원 모집", now.minus(DAY), now.plus(DAY), true, questions);
    }

    // 접수 중이던 모집의 마감 시각을 과거로 옮겨 마감 상태로 만듭니다.
    private void close(long id) {
        jdbc.update("UPDATE recruitment SET closes_at = ? WHERE id = ?", Timestamp.from(now.minusSeconds(60)), id);
    }

    private MockHttpSession applicant(String name) throws Exception {
        MockHttpSession session = new MockHttpSession();
        String credential = "credential-" + UUID.randomUUID();
        String nonce = read("/api/v1/auth/google/nonce", session).get("nonce").asText();
        when(google.verify(credential)).thenReturn(new GoogleIdentity("subject-" + UUID.randomUUID(),
                name + "-" + UUID.randomUUID() + "@gmail.com", name, true, nonce));
        MockHttpServletResponse response = send(post("/api/v1/recruit/session"), session, "{\"credential\":\"" + credential + "\"}");
        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(json(response).get("name").asText()).isEqualTo(name);
        return session;
    }

    // questions는 지원 폼이 보여 준 질문입니다. 서버는 지금의 질문과 같을 때만 답을 받습니다.
    private String application(List<String> questions, String name, String phone, boolean consent, String... answers) {
        var body = mapper.createObjectNode().put("name", name).put("phone", phone).put("consent", consent);
        body.set("questions", mapper.valueToTree(questions));
        body.set("answers", mapper.valueToTree(List.of(answers)));
        return mapper.writeValueAsString(body);
    }

    // 폼은 /recruit/me가 준 모집으로 그립니다. 지원자로 로그인하지 않았거나 모집이 없으면 null입니다.
    private JsonNode shown(MockHttpSession applicant) throws Exception {
        MockHttpServletResponse response = mvc.perform(get("/api/v1/recruit/me").session(applicant)).andReturn().getResponse();
        if (response.getStatus() != 200) return null;
        JsonNode recruitment = json(response).get("recruitment");
        return recruitment == null || recruitment.isNull() ? null : recruitment;
    }

    private List<String> shownQuestions(MockHttpSession applicant) throws Exception {
        List<String> questions = new java.util.ArrayList<>();
        JsonNode recruitment = shown(applicant);
        if (recruitment != null) recruitment.get("questions").forEach((question) -> questions.add(question.asText()));
        return questions;
    }

    // 지원서 주소에는 폼이 보여 준 모집의 번호가 들어갑니다.
    private static String applicationPath(long recruitmentId) {
        return "/api/v1/recruit/" + recruitmentId + "/application";
    }

    private MockHttpServletResponse apply(MockHttpSession applicant, String... answers) throws Exception {
        JsonNode recruitment = shown(applicant);
        return send(put(applicationPath(recruitment == null ? 0 : recruitment.get("id").asLong())), applicant,
                application(shownQuestions(applicant), "지원자", "010-1234-5678", true, answers));
    }

    // 운영진 화면은 지금 보고 있는 지원서와 상태를 함께 보내 발표합니다.
    private MockHttpServletResponse publish(long id) throws Exception {
        var reviewed = mapper.createArrayNode();
        read("/api/v1/admin/recruitments/" + id + "/applications", staff).forEach((item) ->
                reviewed.add(mapper.createObjectNode().put("id", item.get("id").asLong()).put("status", item.get("status").asText())));
        return send(post("/api/v1/admin/recruitments/" + id + "/results"), staff,
                mapper.writeValueAsString(mapper.createObjectNode().set("applications", reviewed)));
    }

    private JsonNode current() throws Exception {
        return read("/api/v1/public/recruitment", null).get("recruitment");
    }

    @Test void onlyThePresidencyManagesRecruitments() throws Exception {
        String path = "/api/v1/admin/recruitments";
        assertThat(status(path, null)).isEqualTo(401);
        assertThat(status(path, session(member("단원", null, false)))).isEqualTo(403);
        assertThat(status(path, session(member("수석", "SECTION_LEAD", false)))).isEqualTo(403);
        assertThat(status(path, session(member("총무", "TREASURER", false)))).isEqualTo(403);
        assertThat(status(path, staff)).isEqualTo(200);
        assertThat(status(path, session(member("단장", "PRESIDENT", false)))).isEqualTo(200);
        assertThat(status(path, session(member("관리자", null, true)))).isEqualTo(200);
        // 부단장이어도 CSRF 토큰 없이는 만들지 못합니다.
        assertThat(mvc.perform(post(path).session(staff).contentType("application/json")
                .content(recruitment("모집", now, now.plus(DAY), true, List.of()))).andReturn().getResponse().getStatus()).isEqualTo(403);
        MockHttpSession lead = session(member("수석", "SECTION_LEAD", false));
        assertThat(send(post(path), lead, recruitment("모집", now, now.plus(DAY), true, List.of())).getStatus()).isEqualTo(403);
    }

    @Test void draftsStayPrivateUntilPublished() throws Exception {
        long id = create("6기 단원 모집", now.minus(DAY), now.plus(DAY), false, "지원 동기");
        assertThat(current().isNull()).isTrue();
        assertThat(read("/api/v1/admin/recruitments", staff).get(0).get("published").asBoolean()).isFalse();

        assertThat(send(put("/api/v1/admin/recruitments/" + id), staff,
                recruitment("6기 단원 모집", now.minus(DAY), now.plus(DAY), true, List.of("지원 동기"))).getStatus()).isEqualTo(200);
        JsonNode shown = current();
        assertThat(shown.get("title").asText()).isEqualTo("6기 단원 모집");
        assertThat(shown.get("state").asText()).isEqualTo("OPEN");
        assertThat(shown.get("intro").asText()).isEqualTo("6기 단원 모집 안내");
        // 로그인 전에는 질문과 결과 안내문이 나가지 않습니다.
        assertThat(shown.has("questions")).isFalse();
        assertThat(shown.toString()).doesNotContain("면접 안내", "첫 연습 안내");
    }

    @Test void currentPrefersOpenThenNearestUpcomingThenLatestClosed() throws Exception {
        create("지난 모집", now.minus(DAY.multipliedBy(40)), now.minus(DAY.multipliedBy(30)), true);
        long recent = create("얼마 전 마감한 모집", now.minus(DAY.multipliedBy(10)), now.minus(DAY), true);
        assertThat(current().get("id").asLong()).isEqualTo(recent);
        assertThat(current().get("state").asText()).isEqualTo("CLOSED");

        create("먼 예정 모집", now.plus(DAY.multipliedBy(60)), now.plus(DAY.multipliedBy(70)), true);
        long soon = create("가까운 예정 모집", now.plus(DAY), now.plus(DAY.multipliedBy(10)), true);
        assertThat(current().get("id").asLong()).isEqualTo(soon);
        assertThat(current().get("state").asText()).isEqualTo("UPCOMING");

        long open = open();
        assertThat(current().get("id").asLong()).isEqualTo(open);
    }

    @Test void rejectsBrokenRecruitmentInput() throws Exception {
        String path = "/api/v1/admin/recruitments";
        assertThat(send(post(path), staff, recruitment("거꾸로 된 기간", now.plus(DAY), now, true, List.of())).getStatus()).isEqualTo(400);
        assertThat(send(post(path), staff, recruitment(" ", now, now.plus(DAY), true, List.of())).getStatus()).isEqualTo(400);
        assertThat(send(post(path), staff, recruitment("빈 질문", now, now.plus(DAY), true, List.of("지원 동기", " "))).getStatus()).isEqualTo(400);
        assertThat(send(post(path), staff, recruitment("긴 질문", now, now.plus(DAY), true, List.of("가".repeat(301)))).getStatus()).isEqualTo(400);
        assertThat(read(path, staff)).isEmpty();
        assertThat(status(path + "/999999", staff)).isEqualTo(404);
    }

    @Test void applicantSubmitsEditsAndWithdrawsWhileOpen() throws Exception {
        long id = open("지원 동기", "노래 경험");
        MockHttpSession anonymous = new MockHttpSession();
        MockHttpServletResponse denied = mvc.perform(get("/api/v1/recruit/me").session(anonymous)).andReturn().getResponse();
        assertThat(denied.getStatus()).isEqualTo(401);
        assertThat(denied.getContentAsString()).contains("RECRUIT_LOGIN_REQUIRED");
        assertThat(apply(anonymous, "동기", "경험").getStatus()).isEqualTo(401);

        MockHttpSession applicant = applicant("한별");
        JsonNode before = read("/api/v1/recruit/me", applicant);
        assertThat(before.get("name").asText()).isEqualTo("한별");
        assertThat(before.get("email").asText()).endsWith("@gmail.com");
        assertThat(before.get("recruitment").get("questions").toString()).isEqualTo("[\"지원 동기\",\"노래 경험\"]");
        assertThat(before.get("recruitment").get("privacyNotice").asText()).isEqualTo("수집 항목 안내");
        assertThat(before.get("application").isNull()).isTrue();

        MockHttpServletResponse submitted = apply(applicant, "노래가 좋아서", "없음");
        assertThat(submitted.getStatus()).isEqualTo(200);
        assertThat(json(submitted).get("status").asText()).isEqualTo("SUBMITTED");
        assertThat(apply(applicant, "노래가 좋아서 지원합니다", "교회 성가대").getStatus()).isEqualTo(200);
        JsonNode mine = read("/api/v1/recruit/me", applicant).get("application");
        assertThat(mine.get("answers").toString()).isEqualTo("[\"노래가 좋아서 지원합니다\",\"교회 성가대\"]");
        assertThat(mine.get("phone").asText()).isEqualTo("010-1234-5678");

        // 한 계정은 지원서 하나이고, 지원자는 단원 가입 승인 대기열에 생기지 않습니다.
        JsonNode list = read("/api/v1/admin/recruitments/" + id + "/applications", staff);
        assertThat(list).hasSize(1);
        assertThat(list.get(0).get("email").asText()).isEqualTo(before.get("email").asText());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member WHERE email = ?", Integer.class, before.get("email").asText())).isZero();

        assertThat(send(delete(applicationPath(id)), applicant, null).getStatus()).isEqualTo(204);
        assertThat(read("/api/v1/recruit/me", applicant).get("application").isNull()).isTrue();
        assertThat(send(delete(applicationPath(id)), applicant, null).getStatus()).isEqualTo(404);
    }

    @Test void rejectsApplicationsOutsideThePeriodOrIncomplete() throws Exception {
        MockHttpSession applicant = applicant("한별");
        // 게시된 모집이 없을 때
        assertThat(apply(applicant, "동기").getStatus()).isEqualTo(409);
        long upcoming = create("예정 모집", now.plus(DAY), now.plus(DAY.multipliedBy(5)), true, "지원 동기");
        MockHttpServletResponse early = apply(applicant, "동기");
        assertThat(early.getStatus()).isEqualTo(409);
        assertThat(early.getContentAsString()).contains("RECRUITMENT_NOT_OPEN");

        jdbc.update("UPDATE recruitment SET opens_at = ? WHERE id = ?", Timestamp.from(now.minus(DAY)), upcoming);
        String path = applicationPath(upcoming);
        List<String> one = List.of("지원 동기");
        assertThat(send(put(path), applicant, application(one, "지원자", "010-1234-5678", false, "동기")).getStatus()).isEqualTo(400);
        assertThat(send(put(path), applicant, application(one, " ", "010-1234-5678", true, "동기")).getStatus()).isEqualTo(400);
        assertThat(send(put(path), applicant, application(one, "지원자", " ", true, "동기")).getStatus()).isEqualTo(400);
        assertThat(send(put(path), applicant, application(one, "지원자", "010-1234-5678", true)).getStatus()).isEqualTo(400);
        assertThat(send(put(path), applicant, application(one, "지원자", "010-1234-5678", true, "동기", "남는 답")).getStatus()).isEqualTo(400);
        assertThat(send(put(path), applicant, application(one, "지원자", "010-1234-5678", true, "  ")).getStatus()).isEqualTo(400);
        assertThat(send(put(path), applicant, application(one, "지원자", "010-1234-5678", true, "가".repeat(2001))).getStatus()).isEqualTo(400);
        assertThat(read("/api/v1/admin/recruitments/" + upcoming + "/applications", staff)).isEmpty();

        assertThat(apply(applicant, "동기").getStatus()).isEqualTo(200);
        close(upcoming);
        assertThat(apply(applicant, "고친 동기").getStatus()).isEqualTo(409);
        assertThat(send(delete(path), applicant, null).getStatus()).isEqualTo(409);
        assertThat(read("/api/v1/recruit/me", applicant).get("application").get("answers").toString()).isEqualTo("[\"동기\"]");
    }

    @Test void resultsStayHiddenUntilStaffPublishThem() throws Exception {
        long id = open("지원 동기");
        MockHttpSession first = applicant("한별");
        MockHttpSession second = applicant("은솔");
        apply(first, "동기 하나");
        apply(second, "동기 둘");
        close(id);
        JsonNode list = read("/api/v1/admin/recruitments/" + id + "/applications", staff);
        long firstId = list.get(0).get("id").asLong();
        long secondId = list.get(1).get("id").asLong();
        String applications = "/api/v1/admin/recruitments/" + id + "/applications/";

        assertThat(send(put(applications + firstId + "/status"), staff, "{\"status\":\"FIRST_PASSED\"}").getStatus()).isEqualTo(204);
        assertThat(send(put(applications + secondId + "/status"), staff, "{\"status\":\"REJECTED\"}").getStatus()).isEqualTo(204);
        JsonNode hidden = read("/api/v1/recruit/me", first).get("application");
        assertThat(hidden.get("status").asText()).isEqualTo("SUBMITTED");
        assertThat(hidden.get("notice").asText()).isEmpty();
        JsonNode staffView = read("/api/v1/admin/recruitments/" + id + "/applications", staff).get(0);
        assertThat(staffView.get("status").asText()).isEqualTo("FIRST_PASSED");
        assertThat(staffView.get("publishedStatus").asText()).isEqualTo("SUBMITTED");

        assertThat(publish(id).getStatus()).isEqualTo(204);
        JsonNode passed = read("/api/v1/recruit/me", first).get("application");
        assertThat(passed.get("status").asText()).isEqualTo("FIRST_PASSED");
        assertThat(passed.get("notice").asText()).isEqualTo("면접 안내");
        assertThat(read("/api/v1/recruit/me", second).get("application").get("status").asText()).isEqualTo("REJECTED");

        // 다음 단계의 결과도 다시 발표하기 전에는 보이지 않습니다.
        send(put(applications + firstId + "/status"), staff, "{\"status\":\"ACCEPTED\"}");
        assertThat(read("/api/v1/recruit/me", first).get("application").get("status").asText()).isEqualTo("FIRST_PASSED");
        assertThat(publish(id).getStatus()).isEqualTo(204);
        JsonNode accepted = read("/api/v1/recruit/me", first).get("application");
        assertThat(accepted.get("status").asText()).isEqualTo("ACCEPTED");
        assertThat(accepted.get("notice").asText()).isEqualTo("첫 연습 안내");
        assertThat(send(put(applications + firstId + "/status"), staff, "{\"status\":\"WINNER\"}").getStatus()).isEqualTo(400);
        assertThat(send(put(applications + "999999/status"), staff, "{\"status\":\"ACCEPTED\"}").getStatus()).isEqualTo(404);
    }

    @Test void applicantsSeeOnlyTheirOwnApplication() throws Exception {
        long id = open("지원 동기");
        MockHttpSession first = applicant("한별");
        MockHttpSession second = applicant("은솔");
        apply(first, "한별의 동기");
        apply(second, "은솔의 동기");
        assertThat(read("/api/v1/recruit/me", first).toString()).contains("한별의 동기").doesNotContain("은솔의 동기");
        // 지원자 세션으로는 운영진 주소도, 단원 주소도 열리지 않습니다.
        assertThat(status("/api/v1/admin/recruitments/" + id + "/applications", first)).isEqualTo(401);
        assertThat(status("/api/v1/notices", first)).isEqualTo(401);
        // 단원으로 로그인했어도 지원자로 로그인하지 않았으면 지원서 주소는 열리지 않습니다.
        assertThat(status("/api/v1/recruit/me", session(member("단원", null, false)))).isEqualTo(401);

        assertThat(send(post("/api/v1/recruit/logout"), first, null).getStatus()).isEqualTo(204);
        assertThat(status("/api/v1/recruit/me", first)).isEqualTo(401);
    }

    @Test void questionsLockOnceSomeoneApplied() throws Exception {
        long id = open("지원 동기", "노래 경험");
        String path = "/api/v1/admin/recruitments/" + id;
        assertThat(send(put(path), staff, recruitment("6기 단원 모집", now.minus(DAY), now.plus(DAY), true, List.of("지원 동기"))).getStatus()).isEqualTo(200);
        assertThat(read(path, staff).get("locked").asBoolean()).isFalse();
        apply(applicant("한별"), "동기");

        assertThat(read(path, staff).get("locked").asBoolean()).isTrue();
        MockHttpServletResponse changed = send(put(path), staff, recruitment("6기 단원 모집", now.minus(DAY), now.plus(DAY), true, List.of("바꾼 질문")));
        assertThat(changed.getStatus()).isEqualTo(409);
        assertThat(changed.getContentAsString()).contains("QUESTIONS_LOCKED");
        // 질문을 그대로 두면 제목과 기간은 고칠 수 있습니다.
        assertThat(send(put(path), staff, recruitment("6기 단원 모집 (연장)", now.minus(DAY), now.plus(DAY.multipliedBy(3)), true, List.of("지원 동기"))).getStatus()).isEqualTo(200);
        assertThat(read(path, staff).get("title").asText()).isEqualTo("6기 단원 모집 (연장)");
        assertThat(read(path, staff).get("applicationCount").asInt()).isEqualTo(1);
    }

    @Test void staffDeleteApplicationsBeforeDeletingARecruitment() throws Exception {
        long id = open("지원 동기");
        apply(applicant("한별"), "동기 하나");
        apply(applicant("은솔"), "동기 둘");
        String path = "/api/v1/admin/recruitments/" + id;
        MockHttpServletResponse kept = send(delete(path), staff, null);
        assertThat(kept.getStatus()).isEqualTo(409);
        assertThat(kept.getContentAsString()).contains("RECRUITMENT_HAS_APPLICATIONS");
        // 접수 중에는 한꺼번에 지우지 못합니다.
        MockHttpServletResponse early = send(delete(path + "/applications"), staff, null);
        assertThat(early.getStatus()).isEqualTo(409);
        assertThat(early.getContentAsString()).contains("RECRUITMENT_NOT_CLOSED");

        long one = read(path + "/applications", staff).get(0).get("id").asLong();
        assertThat(send(delete(path + "/applications/" + one), staff, null).getStatus()).isEqualTo(204);
        assertThat(read(path + "/applications", staff)).hasSize(1);
        close(id);
        assertThat(send(delete(path + "/applications"), staff, null).getStatus()).isEqualTo(204);
        assertThat(read(path + "/applications", staff)).isEmpty();
        assertThat(send(delete(path), staff, null).getStatus()).isEqualTo(204);
        assertThat(status(path, staff)).isEqualTo(404);
    }

    // 지원서가 아직 없으면 질문이 잠기지 않습니다. 그사이 질문이 바뀌면 옛 폼으로 쓴 답은 다른 질문 아래에 붙으므로 받지 않습니다.
    @Test void rejectsAnswersWrittenForQuestionsThatChanged() throws Exception {
        long id = open("지원 동기", "노래 경험");
        MockHttpSession applicant = applicant("한별");
        List<String> seen = shownQuestions(applicant);
        assertThat(seen).containsExactly("지원 동기", "노래 경험");
        assertThat(send(put("/api/v1/admin/recruitments/" + id), staff,
                recruitment("6기 단원 모집", now.minus(DAY), now.plus(DAY), true, List.of("노래 경험", "지원 동기"))).getStatus()).isEqualTo(200);

        String path = applicationPath(id);
        MockHttpServletResponse stale = send(put(path), applicant, application(seen, "지원자", "010-1234-5678", true, "동기", "경험"));
        assertThat(stale.getStatus()).isEqualTo(409);
        assertThat(stale.getContentAsString(StandardCharsets.UTF_8)).contains("QUESTIONS_CHANGED");
        assertThat(read("/api/v1/admin/recruitments/" + id + "/applications", staff)).isEmpty();
        // 폼이 본 질문을 보내지 않은 요청도 받지 않습니다.
        assertThat(send(put(path), applicant, "{\"name\":\"지원자\",\"phone\":\"010-1234-5678\",\"consent\":true,\"answers\":[\"경험\",\"동기\"]}")
                .getStatus()).isEqualTo(400);

        // 새 질문을 보고 다시 쓰면 그 순서대로 저장됩니다.
        assertThat(apply(applicant, "경험", "동기").getStatus()).isEqualTo(200);
        assertThat(read("/api/v1/recruit/me", applicant).get("application").get("answers").toString()).isEqualTo("[\"경험\",\"동기\"]");
    }

    // 접수 중에 결과를 미리 발표한 드문 경우입니다. 지원자가 고치거나 취소한 뒤 다시 내서 발표된 결과를 지울 수 없습니다.
    @Test void publishedResultsCannotBeUndoneByTheApplicant() throws Exception {
        long id = open("지원 동기");
        MockHttpSession applicant = applicant("한별");
        assertThat(apply(applicant, "동기").getStatus()).isEqualTo(200);
        String applications = "/api/v1/admin/recruitments/" + id + "/applications";
        long applicationId = read(applications, staff).get(0).get("id").asLong();
        assertThat(send(put(applications + "/" + applicationId + "/status"), staff, "{\"status\":\"REJECTED\"}").getStatus()).isEqualTo(204);
        assertThat(publish(id).getStatus()).isEqualTo(204);

        MockHttpServletResponse edited = apply(applicant, "고친 동기");
        assertThat(edited.getStatus()).isEqualTo(409);
        assertThat(edited.getContentAsString(StandardCharsets.UTF_8)).contains("APPLICATION_DECIDED");
        MockHttpServletResponse withdrawn = send(delete(applicationPath(id)), applicant, null);
        assertThat(withdrawn.getStatus()).isEqualTo(409);
        assertThat(withdrawn.getContentAsString(StandardCharsets.UTF_8)).contains("APPLICATION_DECIDED");

        JsonNode mine = read("/api/v1/recruit/me", applicant).get("application");
        assertThat(mine.get("status").asText()).isEqualTo("REJECTED");
        assertThat(mine.get("answers").toString()).isEqualTo("[\"동기\"]");
        assertThat(read(applications, staff)).hasSize(1);
    }

    // 지원 주소는 필터에서 열려 있어도 쓰기에는 CSRF 토큰이 필요합니다.
    @Test void applicantWritesNeedACsrfToken() throws Exception {
        long id = open("지원 동기");
        MockHttpSession applicant = applicant("한별");
        String body = application(List.of("지원 동기"), "지원자", "010-1234-5678", true, "동기");
        assertThat(mvc.perform(put(applicationPath(id)).session(applicant).contentType("application/json").content(body))
                .andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(read("/api/v1/recruit/me", applicant).get("application").isNull()).isTrue();
        assertThat(apply(applicant, "동기").getStatus()).isEqualTo(200);
        assertThat(mvc.perform(delete(applicationPath(id)).session(applicant)).andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(mvc.perform(post("/api/v1/recruit/logout").session(applicant)).andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(mvc.perform(post("/api/v1/recruit/session").session(new MockHttpSession()).contentType("application/json")
                .content("{\"credential\":\"credential\"}")).andReturn().getResponse().getStatus()).isEqualTo(403);
        // 토큰 없이 보낸 취소와 로그아웃은 아무것도 바꾸지 못했습니다.
        assertThat(read("/api/v1/recruit/me", applicant).get("application").get("answers").toString()).isEqualTo("[\"동기\"]");
    }

    // 지원서에는 연락처가 있습니다. 직책이 있어도 단장과 부단장이 아니면 어느 관리 주소도 열리지 않습니다.
    @Test void otherStaffReachNoRecruitmentAddress() throws Exception {
        long id = open("지원 동기");
        assertThat(apply(applicant("한별"), "동기").getStatus()).isEqualTo(200);
        String path = "/api/v1/admin/recruitments/" + id;
        long applicationId = read(path + "/applications", staff).get(0).get("id").asLong();
        String input = recruitment("바꾼 제목", now.minus(DAY), now.plus(DAY), true, List.of("지원 동기"));
        for (String role : new String[] { "SECTION_LEAD", "TREASURER" }) {
            MockHttpSession other = session(member(role, role, false));
            assertThat(status(path, other)).as(role).isEqualTo(403);
            MockHttpServletResponse list = mvc.perform(get(path + "/applications").session(other)).andReturn().getResponse();
            assertThat(list.getStatus()).as(role).isEqualTo(403);
            assertThat(list.getContentAsString(StandardCharsets.UTF_8)).doesNotContain("010-1234-5678", "@gmail.com");
            assertThat(send(post("/api/v1/admin/recruitments"), other, input).getStatus()).as(role).isEqualTo(403);
            assertThat(send(put(path), other, input).getStatus()).as(role).isEqualTo(403);
            assertThat(send(put(path + "/applications/" + applicationId + "/status"), other, "{\"status\":\"ACCEPTED\"}").getStatus()).as(role).isEqualTo(403);
            assertThat(send(post(path + "/results"), other, "{\"applications\":[{\"id\":" + applicationId + ",\"status\":\"SUBMITTED\"}]}")
                    .getStatus()).as(role).isEqualTo(403);
            assertThat(send(delete(path + "/applications/" + applicationId), other, null).getStatus()).as(role).isEqualTo(403);
            assertThat(send(delete(path + "/applications"), other, null).getStatus()).as(role).isEqualTo(403);
            assertThat(send(delete(path), other, null).getStatus()).as(role).isEqualTo(403);
        }
        JsonNode kept = read(path + "/applications", staff);
        assertThat(kept).hasSize(1);
        assertThat(kept.get(0).get("status").asText()).isEqualTo("SUBMITTED");
        assertThat(read(path, staff).get("title").asText()).isEqualTo("6기 단원 모집");
    }

    // 접수 기간 안이어도 게시하지 않은 모집은 지원자에게 보이지 않고 지원서도 받지 않습니다.
    @Test void draftsInsideThePeriodTakeNoApplications() throws Exception {
        long draft = create("초안 모집", now.minus(DAY), now.plus(DAY), false, "초안의 질문");
        MockHttpSession applicant = applicant("한별");
        JsonNode me = read("/api/v1/recruit/me", applicant);
        assertThat(me.get("recruitment").isNull()).isTrue();
        assertThat(me.toString()).doesNotContain("초안 모집", "초안의 질문");
        MockHttpServletResponse refused = send(put(applicationPath(draft)), applicant,
                application(List.of("초안의 질문"), "지원자", "010-1234-5678", true, "동기"));
        assertThat(refused.getStatus()).isEqualTo(409);
        assertThat(refused.getContentAsString(StandardCharsets.UTF_8)).contains("RECRUITMENT_NOT_OPEN");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM recruit_application", Integer.class)).isZero();
    }

    // 다른 로그인 요청에 쓰려고 만든 구글 확인값으로는 지원자로 로그인할 수 없습니다.
    @Test void loginRejectsACredentialMadeForAnotherNonce() throws Exception {
        MockHttpSession session = new MockHttpSession();
        read("/api/v1/auth/google/nonce", session);
        when(google.verify("borrowed")).thenReturn(new GoogleIdentity("subject-borrowed", "borrowed@gmail.com", "한별", true, "nonce-from-elsewhere"));
        MockHttpServletResponse response = send(post("/api/v1/recruit/session"), session, "{\"credential\":\"borrowed\"}");
        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString(StandardCharsets.UTF_8)).contains("INVALID_GOOGLE_NONCE");
        assertThat(status("/api/v1/recruit/me", session)).isEqualTo(401);
    }

    // 폼을 연 뒤 모집이 바뀌면 그 폼으로 보낸 요청은 다른 모집에 닿지 않습니다. 질문이 같아도 안내문과 개인정보 안내는 다를 수 있습니다.
    @Test void writesStayWithTheRecruitmentTheFormShowed() throws Exception {
        long first = open("지원 동기");
        MockHttpSession applicant = applicant("한별");
        assertThat(shown(applicant).get("id").asLong()).isEqualTo(first);
        close(first);
        long second = create("7기 단원 모집", now.minus(DAY), now.plus(DAY), true, "지원 동기");
        String body = application(List.of("지원 동기"), "지원자", "010-1234-5678", true, "동기");
        String secondApplications = "/api/v1/admin/recruitments/" + second + "/applications";

        MockHttpServletResponse stale = send(put(applicationPath(first)), applicant, body);
        assertThat(stale.getStatus()).isEqualTo(409);
        assertThat(stale.getContentAsString(StandardCharsets.UTF_8)).contains("RECRUITMENT_CHANGED");
        assertThat(read(secondApplications, staff)).isEmpty();

        // 새 모집을 보고 낸 지원서는 받습니다.
        assertThat(send(put(applicationPath(second)), applicant, body).getStatus()).isEqualTo(200);
        // 옛 폼의 취소가 새 모집의 지원서를 지우지 않습니다.
        MockHttpServletResponse withdrawn = send(delete(applicationPath(first)), applicant, null);
        assertThat(withdrawn.getStatus()).isEqualTo(409);
        assertThat(withdrawn.getContentAsString(StandardCharsets.UTF_8)).contains("RECRUITMENT_CHANGED");
        assertThat(read(secondApplications, staff)).hasSize(1);
        assertThat(send(delete(applicationPath(second)), applicant, null).getStatus()).isEqualTo(204);
        assertThat(read(secondApplications, staff)).isEmpty();
    }

    // 지원서를 저장한 직후 운영진이 모집을 내려도, 저장된 지원서는 저장된 대로 답합니다.
    @Test void aSavedApplicationIsAnsweredEvenIfTheRecruitmentIsTakenDownRightAfter() throws Exception {
        long id = open("지원 동기");
        MockHttpSession applicant = applicant("한별");
        String body = application(List.of("지원 동기"), "지원자", "010-1234-5678", true, "동기");
        // 저장할 때는 모집이 있고, 그 뒤로는 게시된 모집이 없습니다.
        doCallRealMethod().doReturn(Optional.empty()).when(recruitments).current();

        MockHttpServletResponse saved = send(put(applicationPath(id)), applicant, body);
        assertThat(saved.getStatus()).isEqualTo(200);
        assertThat(json(saved).get("status").asText()).isEqualTo("SUBMITTED");
        assertThat(json(saved).get("answers").toString()).isEqualTo("[\"동기\"]");
    }

    // 발표는 운영진이 화면에서 본 상태만 내보냅니다. 그사이 다른 운영진이 바꾼 것이 있으면 아무것도 발표하지 않습니다.
    @Test void publishingRefusesStatusesTheStaffDidNotReview() throws Exception {
        long id = open("지원 동기");
        MockHttpSession first = applicant("한별");
        MockHttpSession second = applicant("은솔");
        apply(first, "동기 하나");
        apply(second, "동기 둘");
        close(id);
        String path = "/api/v1/admin/recruitments/" + id;
        JsonNode list = read(path + "/applications", staff);
        long firstId = list.get(0).get("id").asLong();
        long secondId = list.get(1).get("id").asLong();
        assertThat(send(put(path + "/applications/" + firstId + "/status"), staff, "{\"status\":\"FIRST_PASSED\"}").getStatus()).isEqualTo(204);
        // 한 운영진이 본 화면입니다. 한별은 1차 합격, 은솔은 접수 완료입니다.
        String reviewed = "{\"applications\":[{\"id\":" + firstId + ",\"status\":\"FIRST_PASSED\"},{\"id\":" + secondId + ",\"status\":\"SUBMITTED\"}]}";
        // 그사이 다른 운영진이 은솔을 불합격으로 바꿨습니다.
        assertThat(send(put(path + "/applications/" + secondId + "/status"), staff, "{\"status\":\"REJECTED\"}").getStatus()).isEqualTo(204);

        MockHttpServletResponse refused = send(post(path + "/results"), staff, reviewed);
        assertThat(refused.getStatus()).isEqualTo(409);
        assertThat(refused.getContentAsString(StandardCharsets.UTF_8)).contains("APPLICATIONS_CHANGED");
        assertThat(read("/api/v1/recruit/me", first).get("application").get("status").asText()).isEqualTo("SUBMITTED");
        assertThat(read("/api/v1/recruit/me", second).get("application").get("status").asText()).isEqualTo("SUBMITTED");
        assertThat(read(path, staff).get("resultsPublishedAt").isNull()).isTrue();

        // 지원서가 빠진 목록, 같은 지원서를 두 번 적은 목록, 본 상태를 보내지 않은 요청도 받지 않습니다.
        assertThat(send(post(path + "/results"), staff, "{\"applications\":[{\"id\":" + firstId + ",\"status\":\"FIRST_PASSED\"}]}").getStatus()).isEqualTo(409);
        assertThat(send(post(path + "/results"), staff, "{\"applications\":[{\"id\":" + firstId + ",\"status\":\"FIRST_PASSED\"},{\"id\":" + firstId
                + ",\"status\":\"FIRST_PASSED\"},{\"id\":" + secondId + ",\"status\":\"REJECTED\"}]}").getStatus()).isEqualTo(409);
        assertThat(send(post(path + "/results"), staff, "{}").getStatus()).isEqualTo(400);
        assertThat(send(post(path + "/results"), staff, null).getStatus()).isEqualTo(400);
        assertThat(read("/api/v1/recruit/me", second).get("application").get("status").asText()).isEqualTo("SUBMITTED");

        // 바뀐 목록을 다시 보고 발표하면 나갑니다.
        assertThat(publish(id).getStatus()).isEqualTo(204);
        assertThat(read("/api/v1/recruit/me", first).get("application").get("status").asText()).isEqualTo("FIRST_PASSED");
        assertThat(read("/api/v1/recruit/me", second).get("application").get("status").asText()).isEqualTo("REJECTED");
    }

    // 발표는 모집 줄을 잡은 채 지원서를 견주고 내보냅니다. 그 줄을 잡고 있는 동안 write가 기다리는지 보고,
    // 그동안 지원서 목록이 그대로인지 확인한 뒤, 잠금이 풀리고 나서 끝난 write의 응답을 돌려줍니다.
    private MockHttpServletResponse heldBackWhilePublishing(long id, Callable<MockHttpServletResponse> write) throws Exception {
        String applications = "/api/v1/admin/recruitments/" + id + "/applications";
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try (Connection publishing = DriverManager.getConnection(database.getJdbcUrl(), database.getUsername(), database.getPassword())) {
            publishing.setAutoCommit(false);
            try (var lock = publishing.prepareStatement("SELECT id FROM recruitment WHERE id = ? FOR UPDATE")) {
                lock.setLong(1, id);
                lock.executeQuery();
            }
            String before = read(applications, staff).toString();
            Future<MockHttpServletResponse> written = pool.submit(write);
            assertThatThrownBy(() -> written.get(1, TimeUnit.SECONDS)).isInstanceOf(TimeoutException.class);
            assertThat(read(applications, staff).toString()).isEqualTo(before);

            publishing.commit();
            return written.get(20, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
    }

    // 발표가 모집 줄을 잡고 있는 동안에는 상태 바꾸기가 기다립니다. 기다리지 않으면 발표가 상태를 견준 직후에 바뀐 것이 함께 나갑니다.
    @Test void statusChangesWaitWhileResultsAreBeingPublished() throws Exception {
        long id = open("지원 동기");
        apply(applicant("한별"), "동기");
        String applications = "/api/v1/admin/recruitments/" + id + "/applications";
        long applicationId = read(applications, staff).get(0).get("id").asLong();

        MockHttpServletResponse decided = heldBackWhilePublishing(id, () ->
                send(put(applications + "/" + applicationId + "/status"), staff, "{\"status\":\"REJECTED\"}"));
        assertThat(decided.getStatus()).isEqualTo(204);
        assertThat(read(applications, staff).get(0).get("status").asText()).isEqualTo("REJECTED");
    }

    // 지원서 하나를 지우는 것도 발표를 기다립니다. 기다리지 않으면 발표가 목록을 견준 직후에 지원서가 줄어도 발표가 거절되지 않습니다.
    @Test void deletingAnApplicationWaitsWhileResultsAreBeingPublished() throws Exception {
        long id = open("지원 동기");
        apply(applicant("한별"), "동기");
        String applications = "/api/v1/admin/recruitments/" + id + "/applications";
        long applicationId = read(applications, staff).get(0).get("id").asLong();

        MockHttpServletResponse deleted = heldBackWhilePublishing(id, () -> send(delete(applications + "/" + applicationId), staff, null));
        assertThat(deleted.getStatus()).isEqualTo(204);
        assertThat(read(applications, staff)).isEmpty();
    }
}
