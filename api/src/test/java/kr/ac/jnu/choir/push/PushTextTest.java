package kr.ac.jnu.choir.push;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import org.junit.jupiter.api.Test;

class PushTextTest {
    @Test void collapsesWhitespaceIntoOneLine() {
        assertThat(PushListener.preview("가\n\n나 \t 다 ")).isEqualTo("가 나 다");
        assertThat(PushListener.preview(" \n ")).isEqualTo("");
    }

    @Test void cutsAfterEightyCharacters() {
        assertThat(PushListener.preview("가".repeat(80))).isEqualTo("가".repeat(80));
        assertThat(PushListener.preview("가".repeat(81))).isEqualTo("가".repeat(80) + "…");
    }

    // 이모지는 문자(char) 두 개라서, 문자 수로 자르면 반쪽만 남아 깨진 글자가 됩니다.
    @Test void neverCutsAnEmojiInHalf() {
        assertThat(PushListener.preview("가".repeat(79) + "🎵나")).isEqualTo("가".repeat(79) + "🎵…");
    }

    @Test void writesEventTimeInSeoul() {
        assertThat(PushListener.when(Instant.parse("2026-12-19T05:00:00Z"), Instant.parse("2026-12-19T08:00:00Z")))
                .isEqualTo("12월 19일(토) 14:00~17:00");
    }

    // 서울 날짜로 하루를 넘기면 끝에도 날짜를 붙입니다. UTC로는 같은 날이어도 서울로는 다음 날입니다.
    @Test void addsEndDateWhenItEndsOnAnotherDay() {
        assertThat(PushListener.when(Instant.parse("2026-12-19T12:00:00Z"), Instant.parse("2026-12-19T16:00:00Z")))
                .isEqualTo("12월 19일(토) 21:00~12월 20일(일) 01:00");
    }
}
