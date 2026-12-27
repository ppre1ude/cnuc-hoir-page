package kr.ac.jnu.choir.ledger;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;
import kr.ac.jnu.choir.common.ApiException;
import kr.ac.jnu.choir.member.Member;
import kr.ac.jnu.choir.member.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

// 올해는 한국 시간으로 정합니다. 세계 표준시로는 아직 12월 31일인 한국의 새해 첫 30분에 시계를 세워 확인합니다.
@SpringBootTest
@Testcontainers
@Import(LedgerYearTest.TestConfig.class)
class LedgerYearTest {
    @TestConfiguration static class TestConfig {
        @Bean @Primary Clock ledgerTestClock() {
            return Clock.fixed(Instant.parse("2026-12-31T15:30:00Z"), ZoneOffset.UTC);
        }
    }
    @Container static final PostgreSQLContainer database = new PostgreSQLContainer("postgres:17-alpine");
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", database::getJdbcUrl);
        registry.add("spring.datasource.username", database::getUsername);
        registry.add("spring.datasource.password", database::getPassword);
    }

    @Autowired LedgerService ledger;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    Member treasurer;

    @BeforeEach void setup() {
        jdbc.update("DELETE FROM ledger_entry_log");
        jdbc.update("DELETE FROM ledger_entry");
        treasurer = members.save(new Member(UUID.randomUUID() + "@example.org", "김총무", "{noop}password", Clock.systemUTC()));
    }

    @Test void theDefaultYearFollowsSeoulTime() {
        LedgerService.Ledger shown = ledger.year(null);
        assertThat(shown.year()).isEqualTo(2027);
        assertThat(shown.years()).containsExactly(2027);
    }

    @Test void datesAreAcceptedUpToNextYearInSeoulTime() {
        ledger.create(LocalDate.parse("2028-12-31"), LedgerService.Kind.EXPENSE, "내년 지출", 1_000, "", treasurer);
        assertThat(ledger.year(2028).entries()).hasSize(1);
        assertThat(ledger.year(null).years()).containsExactly(2028, 2027);
        assertThat(org.assertj.core.api.Assertions.catchThrowableOfType(ApiException.class,
                () -> ledger.create(LocalDate.parse("2029-01-01"), LedgerService.Kind.EXPENSE, "너무 먼 날짜", 1_000, "", treasurer)).getCode())
                .isEqualTo("INVALID_LEDGER_DATE");
        assertThat(org.assertj.core.api.Assertions.catchThrowableOfType(ApiException.class, () -> ledger.year(2029)).getCode())
                .isEqualTo("INVALID_LEDGER_YEAR");
    }
}
