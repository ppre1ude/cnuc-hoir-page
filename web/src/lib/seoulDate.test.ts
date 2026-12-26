import { expect, test } from "vitest";
import { shortDate } from "./seoulDate";

test("날짜는 달과 날만, 필요하면 해까지 보여 준다", () => {
  expect(shortDate("2026-03-02")).toBe("3. 2.");
  expect(shortDate("2026-12-25", true)).toBe("2026. 12. 25.");
});
