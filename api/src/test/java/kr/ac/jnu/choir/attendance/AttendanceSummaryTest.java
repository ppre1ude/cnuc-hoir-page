package kr.ac.jnu.choir.attendance;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import java.sql.Timestamp;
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
class AttendanceSummaryTest {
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
    Instant now;

    @BeforeEach void setup() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(security).build();
        now = Instant.now();
        jdbc.update("DELETE FROM attendance_eligibility_snapshot");
        jdbc.update("DELETE FROM attendance");
        jdbc.update("DELETE FROM check_in_session");
        jdbc.update("DELETE FROM event");
        jdbc.update("DELETE FROM member_role");
        jdbc.update("UPDATE member SET status = 'REVOKED'");
    }

    private Member member(String name, String status, String type) {
        Member member = members.save(new Member(UUID.randomUUID() + "@example.org", name, "{noop}password", Clock.systemUTC()));
        jdbc.update("UPDATE member SET status = ?, member_type = ?, part = 'ALTO', cohort = 5, email_verified_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
                status, type, member.getId());
        return members.findById(member.getId()).orElseThrow();
    }

    private MockHttpSession session(Member member) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute("memberId", member.getId());
        session.setAttribute("authVersion", member.getAuthVersion());
        return session;
    }

    private Member staff(String name) {
        Member member = member(name, "APPROVED", "ACTIVE");
        jdbc.update("INSERT INTO member_role (member_id, role, part, assigned_by_member_id, assigned_at) VALUES (?, 'SECTION_LEAD', 'ALTO', ?, CURRENT_TIMESTAMP(6))",
                member.getId(), member.getId());
        return member;
    }

    // 지금으로부터 offset만큼 떨어진 시각에 두 시간짜리 일정을 만듭니다.
    private long event(String title, Duration offset, EventKind kind) {
        Instant start = now.plus(offset);
        return events.create(title, "", start, start.plus(Duration.ofHours(2)), kind,
                kind == EventKind.PART_REHEARSAL ? Part.ALTO : null, false, false, null).getId();
    }

    private long regular(String title, int daysAgo) {
        return event(title, Duration.ofDays(-daysAgo), EventKind.REGULAR_REHEARSAL);
    }

    // 출석 창을 열고 대상 명단에 단원을 넣습니다. closed가 false면 닫지 않은 창입니다.
    private void window(long eventId, boolean closed, Member... targets) {
        Long id = jdbc.queryForObject("INSERT INTO check_in_session (event_id,opened_at,expires_at,closed_at,qr_token_hash,code_hash,code) "
                + "VALUES (?,?,?,?,?,?,'0000') RETURNING id", Long.class, eventId, Timestamp.from(now), Timestamp.from(now),
                closed ? Timestamp.from(now) : null, "0".repeat(64), "0".repeat(64));
        for (Member target : targets) {
            jdbc.update("INSERT INTO attendance_eligibility_snapshot (check_in_session_id,member_id,snapshotted_at) VALUES (?,?,?)",
                    id, target.getId(), Timestamp.from(now));
        }
    }

    private void record(long eventId, Member member, String status) {
        jdbc.update("INSERT INTO attendance (event_id,member_id,status,checked_in_at) VALUES (?,?,?,?)",
                eventId, member.getId(), status, "MISSED".equals(status) ? null : Timestamp.from(now));
    }

    private String period() {
        return "?from=" + now.minus(Duration.ofDays(90)) + "&to=" + now.plus(Duration.ofDays(1));
    }

    private MockHttpServletResponse mine(Member member, String query) throws Exception {
        return mvc.perform(get("/api/v1/attendance/me/summary" + query).session(session(member))).andReturn().getResponse();
    }

    private MockHttpServletResponse table(Member member, String query) throws Exception {
        return mvc.perform(get("/api/v1/admin/attendance/summary" + query).session(session(member))).andReturn().getResponse();
    }

    @Test void countsRecordedStatesAndAbsencesNobodyRecorded() throws Exception {
        Member member = member("가은", "APPROVED", "ACTIVE");
        record(regular("출석한 연습", 10), member, "CHECKED_IN");
        record(regular("늦은 연습", 9), member, "LATE");
        // 출석 창이 닫혔는데 기록이 없으면 미출석입니다.
        window(event("닫힌 창", Duration.ofDays(-8), EventKind.EXTRA_REHEARSAL), true, member);
        record(regular("정정으로 남은 미출석", 7), member, "MISSED");
        // 창을 닫지 않았어도 연습이 끝났으면 미출석입니다.
        window(regular("닫지 않고 끝난 연습", 5), false, member);
        assertThat(mine(member, period()).getContentAsString()).isEqualTo("{\"checkedIn\":1,\"late\":1,\"missed\":3}");
    }

    @Test void leavesOutRehearsalsThatShouldNotCount() throws Exception {
        Member member = member("가은", "APPROVED", "ACTIVE");
        record(regular("출석한 연습", 10), member, "CHECKED_IN");
        regular("출석을 받지 않은 연습", 6);
        // 지금 진행 중이고 창이 열려 있으면 아직 미출석이 아닙니다.
        window(event("진행 중인 연습", Duration.ofMinutes(-30), EventKind.REGULAR_REHEARSAL), false, member);
        long cancelled = regular("취소된 연습", 4);
        window(cancelled, true, member);
        events.cancel(cancelled);
        record(event("파트연습", Duration.ofDays(-3), EventKind.PART_REHEARSAL), member, "MISSED");
        record(event("총회", Duration.ofDays(-2), EventKind.EVENT), member, "LATE");
        record(regular("기간 밖 연습", 200), member, "LATE");
        assertThat(mine(member, period()).getContentAsString()).isEqualTo("{\"checkedIn\":1,\"late\":0,\"missed\":0}");
    }

    // 출석 창을 닫았다 다시 열면 한 일정에 창이 여럿 남습니다. 가장 최근 창 하나만 봅니다.
    @Test void reopenedWindowsCountOnceAndWaitWhileTheLatestIsOpen() throws Exception {
        Member member = member("가은", "APPROVED", "ACTIVE");
        long closedTwice = regular("두 번 닫은 연습", 6);
        window(closedTwice, true, member);
        window(closedTwice, true, member);
        long reopened = event("다시 열어 진행 중인 연습", Duration.ofMinutes(-30), EventKind.REGULAR_REHEARSAL);
        window(reopened, true, member);
        window(reopened, false, member);
        assertThat(mine(member, period()).getContentAsString()).isEqualTo("{\"checkedIn\":0,\"late\":0,\"missed\":1}");
    }

    @Test void staffSeeEveryActiveMemberWithTheSameNumbers() throws Exception {
        Member staff = staff("운영진");
        Member active = member("가은", "APPROVED", "ACTIVE");
        Member quiet = member("나래", "APPROVED", "ACTIVE");
        Member obWithRecord = member("다온", "APPROVED", "OB");
        member("라희", "APPROVED", "OB");
        member("마루", "APPROVAL_PENDING", null);
        Member revoked = member("바다", "REVOKED", "ACTIVE");
        long rehearsal = regular("정기연습", 10);
        record(rehearsal, active, "CHECKED_IN");
        record(rehearsal, obWithRecord, "LATE");
        record(rehearsal, revoked, "CHECKED_IN");
        window(rehearsal, true, active, quiet);

        String body = table(staff, period()).getContentAsString();
        assertThat(body).contains(row(active, "가은", "ACTIVE", 1, 0, 0), row(quiet, "나래", "ACTIVE", 0, 0, 1),
                row(obWithRecord, "다온", "OB", 0, 1, 0), row(staff, "운영진", "ACTIVE", 0, 0, 0));
        assertThat(body).doesNotContain("라희", "마루", "바다");
        // 이름순입니다.
        assertThat(body.indexOf("가은")).isLessThan(body.indexOf("나래"));
        assertThat(body.indexOf("나래")).isLessThan(body.indexOf("다온"));
        // 단원이 보는 숫자와 운영진이 보는 숫자는 같습니다.
        assertThat(mine(quiet, period()).getContentAsString()).isEqualTo("{\"checkedIn\":0,\"late\":0,\"missed\":1}");
    }

    private static String row(Member member, String name, String type, int checkedIn, int late, int missed) {
        return "{\"memberId\":" + member.getId() + ",\"name\":\"" + name + "\",\"part\":\"ALTO\",\"cohort\":5,\"memberType\":\""
                + type + "\",\"checkedIn\":" + checkedIn + ",\"late\":" + late + ",\"missed\":" + missed + "}";
    }

    @Test void onlyStaffSeeTheTableAndThePeriodIsChecked() throws Exception {
        assertThat(mvc.perform(get("/api/v1/attendance/me/summary" + period())).andReturn().getResponse().getStatus()).isEqualTo(401);
        assertThat(mvc.perform(get("/api/v1/admin/attendance/summary" + period())).andReturn().getResponse().getStatus()).isEqualTo(401);
        Member pending = member("마루", "APPROVAL_PENDING", null);
        assertThat(mine(pending, period()).getStatus()).isEqualTo(403);
        Member ordinary = member("가은", "APPROVED", "ACTIVE");
        assertThat(mine(ordinary, period()).getStatus()).isEqualTo(200);
        assertThat(table(ordinary, period()).getStatus()).isEqualTo(403);
        Member staff = staff("운영진");
        assertThat(table(staff, period()).getStatus()).isEqualTo(200);

        String backwards = "?from=" + now + "&to=" + now.minus(Duration.ofDays(1));
        String tooLong = "?from=" + now.minus(Duration.ofDays(800)) + "&to=" + now;
        for (String query : new String[] { backwards, tooLong }) {
            assertThat(mine(ordinary, query).getStatus()).isEqualTo(400);
            assertThat(mine(ordinary, query).getContentAsString()).contains("INVALID_PERIOD");
            assertThat(table(staff, query).getStatus()).isEqualTo(400);
        }
        assertThat(mine(ordinary, "").getStatus()).isEqualTo(400);
    }
}
