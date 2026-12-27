package kr.ac.jnu.choir.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class IcsWriterTest {
    private static final Instant START = Instant.parse("2027-01-04T09:00:00Z");
    private static final Instant END = Instant.parse("2027-01-04T11:00:00Z");
    private static final Instant UPDATED = Instant.parse("2026-12-27T01:02:03Z");

    private static IcsWriter.Entry entry(String title, String description) {
        return new IcsWriter.Entry(7, title, description, START, END, UPDATED);
    }

    @Test void writesOneEventWithUtcTimesAndCrlfLines() {
        String ics = IcsWriter.write("전남대학교 합창단", List.of(entry("정기연습", "")));
        assertThat(ics.split("\r\n")).containsExactly(
                "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//cnuchoir.com//portal//KO", "CALSCALE:GREGORIAN",
                "METHOD:PUBLISH", "X-WR-CALNAME:전남대학교 합창단", "X-WR-TIMEZONE:Asia/Seoul",
                "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
                "BEGIN:VEVENT", "UID:event-7@cnuchoir.com", "DTSTAMP:20261227T010203Z",
                "DTSTART:20270104T090000Z", "DTEND:20270104T110000Z", "SUMMARY:정기연습",
                "END:VEVENT", "END:VCALENDAR");
        assertThat(ics).endsWith("\r\n");
        assertThat(ics.replace("\r\n", "")).doesNotContain("\n").doesNotContain("\r");
    }

    @Test void calendarWithoutEventsIsStillValid() {
        String ics = IcsWriter.write("전남대학교 합창단", List.of());
        assertThat(ics).startsWith("BEGIN:VCALENDAR\r\n").endsWith("END:VCALENDAR\r\n").doesNotContain("VEVENT");
    }

    @Test void escapesSeparatorsAndLineBreaksInText() {
        String ics = IcsWriter.write("합창단", List.of(entry("연습; 2층, 대강당 \\ 앞", "첫 줄\n둘째 줄\r\n셋째 줄")));
        assertThat(ics).contains("SUMMARY:연습\\; 2층\\, 대강당 \\\\ 앞\r\n");
        assertThat(ics).contains("DESCRIPTION:첫 줄\\n둘째 줄\\n셋째 줄\r\n");
    }

    @Test void leavesOutBlankDescription() {
        assertThat(IcsWriter.write("합창단", List.of(entry("정기연습", "  \n "))))
                .contains("SUMMARY:정기연습").doesNotContain("DESCRIPTION");
    }

    // 캘린더 앱은 75바이트를 넘는 줄을 거부할 수 있습니다. 한글은 한 글자가 3바이트라 글자 가운데서 끊으면 깨집니다.
    @Test void foldsLongLinesAt75BytesWithoutSplittingACharacter() {
        String title = "가나다라마바사아자차카타파하".repeat(5);
        String ics = IcsWriter.write("합창단", List.of(entry(title, "")));
        // 바이트로 바꾼 뒤 CRLF에서 잘라, 잘린 조각마다 온전한 UTF-8인지 엄격하게 읽습니다.
        byte[] all = ics.getBytes(StandardCharsets.UTF_8);
        int start = 0;
        for (int index = 0; index + 1 < all.length; index++) {
            if (all[index] != 13 || all[index + 1] != 10) continue;
            byte[] line = java.util.Arrays.copyOfRange(all, start, index);
            assertThat(line.length).isLessThanOrEqualTo(75);
            assertThat(decodesStrictly(line)).as(new String(line, StandardCharsets.UTF_8)).isTrue();
            start = index + 2;
        }
        // 접은 줄은 다음 줄 맨 앞의 빈칸 하나로 이어집니다. 펴면 원래 값이 그대로 나옵니다.
        assertThat(ics.replace("\r\n ", "")).contains("SUMMARY:" + title + "\r\n");
        assertThat(ics).contains("\r\n ");
    }

    private static boolean decodesStrictly(byte[] bytes) {
        try {
            StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                    .decode(java.nio.ByteBuffer.wrap(bytes));
            return true;
        } catch (java.nio.charset.CharacterCodingException broken) {
            return false;
        }
    }
}
