package kr.ac.jnu.choir.push;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class NoticePreviewTest {
    @Test void collapsesWhitespaceIntoOneLine() {
        assertThat(NoticePushListener.preview("가\n\n나 \t 다 ")).isEqualTo("가 나 다");
        assertThat(NoticePushListener.preview(" \n ")).isEqualTo("");
    }

    @Test void cutsAfterEightyCharacters() {
        assertThat(NoticePushListener.preview("가".repeat(80))).isEqualTo("가".repeat(80));
        assertThat(NoticePushListener.preview("가".repeat(81))).isEqualTo("가".repeat(80) + "…");
    }

    // 이모지는 문자(char) 두 개라서, 문자 수로 자르면 반쪽만 남아 깨진 글자가 됩니다.
    @Test void neverCutsAnEmojiInHalf() {
        assertThat(NoticePushListener.preview("가".repeat(79) + "🎵나")).isEqualTo("가".repeat(79) + "🎵…");
    }
}
