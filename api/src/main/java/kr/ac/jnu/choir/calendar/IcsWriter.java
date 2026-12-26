package kr.ac.jnu.choir.calendar;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;

// 캘린더 앱이 읽는 .ics 글(RFC 5545)을 만듭니다. 줄은 CRLF로 끝나고, 75바이트를 넘는 줄은 다음 줄 맨 앞 빈칸으로 잇습니다.
final class IcsWriter {
    private static final DateTimeFormatter UTC = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
    private static final int MAX_LINE_BYTES = 75;

    private IcsWriter() {
    }

    record Entry(long id, String title, String description, Instant startAt, Instant endAt, Instant updatedAt) {}

    static String write(String calendarName, List<Entry> entries) {
        StringBuilder out = new StringBuilder();
        line(out, "BEGIN:VCALENDAR");
        line(out, "VERSION:2.0");
        line(out, "PRODID:-//cnuchoir.com//portal//KO");
        line(out, "CALSCALE:GREGORIAN");
        line(out, "METHOD:PUBLISH");
        line(out, "X-WR-CALNAME:" + text(calendarName));
        line(out, "X-WR-TIMEZONE:Asia/Seoul");
        // 캘린더 앱에 한 시간마다 다시 읽어 달라고 알립니다. 실제 주기는 앱이 정합니다.
        line(out, "REFRESH-INTERVAL;VALUE=DURATION:PT1H");
        line(out, "X-PUBLISHED-TTL:PT1H");
        for (Entry entry : entries) {
            line(out, "BEGIN:VEVENT");
            // 번호가 같으면 시각이 바뀌어도 캘린더 앱이 같은 일정으로 고칩니다.
            line(out, "UID:event-" + entry.id() + "@cnuchoir.com");
            line(out, "DTSTAMP:" + UTC.format(entry.updatedAt()));
            line(out, "DTSTART:" + UTC.format(entry.startAt()));
            line(out, "DTEND:" + UTC.format(entry.endAt()));
            line(out, "SUMMARY:" + text(entry.title()));
            if (entry.description() != null && !entry.description().isBlank()) {
                line(out, "DESCRIPTION:" + text(entry.description().strip()));
            }
            line(out, "END:VEVENT");
        }
        line(out, "END:VCALENDAR");
        return out.toString();
    }

    private static String text(String value) {
        return value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
                .replace("\r\n", "\\n").replace("\r", "\\n").replace("\n", "\\n");
    }

    // 한글은 한 글자가 3바이트라 글자 단위로 세어, 글자 가운데서 줄을 끊지 않습니다.
    private static void line(StringBuilder out, String content) {
        int used = 0;
        for (int index = 0; index < content.length(); ) {
            int codePoint = content.codePointAt(index);
            int size = new String(Character.toChars(codePoint)).getBytes(StandardCharsets.UTF_8).length;
            if (used + size > MAX_LINE_BYTES) {
                out.append("\r\n ");
                used = 1;
            }
            out.appendCodePoint(codePoint);
            used += size;
            index += Character.charCount(codePoint);
        }
        out.append("\r\n");
    }
}
