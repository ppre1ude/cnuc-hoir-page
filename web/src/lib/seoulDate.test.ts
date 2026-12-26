import { expect, test } from "vitest";
import { seoulDay, shortDate } from "./seoulDate";

test("날짜는 달과 날만, 필요하면 해까지 보여 준다", () => {
  expect(shortDate("2026-03-02")).toBe("3. 2.");
  expect(shortDate("2026-12-25", true)).toBe("2026. 12. 25.");
});

test("며칠인지는 한국 시간으로 정한다", () => {
  expect(seoulDay(new Date("2026-12-31T14:59:00Z"))).toBe("2026-12-31");
  expect(seoulDay("2026-12-31T15:30:00Z")).toBe("2027-01-01");
  expect(shortDate(seoulDay("2026-12-20T03:00:00Z"))).toBe("12. 20.");
});
