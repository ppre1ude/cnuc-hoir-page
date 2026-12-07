import { expect, test } from "vitest";
import manifest from "./manifest";

test("홈 화면에 설치하면 단원 홈에서 독립 창으로 열린다", () => {
  const m = manifest();
  expect(m.name).toBe("전남대학교 합창단");
  expect(m.short_name).toBe("전남대 합창단");
  expect(m.start_url).toBe("/dashboard");
  expect(m.display).toBe("standalone");
  expect(m.lang).toBe("ko");
  expect(m.icons).toEqual([
    { src: "/app-icon/192", sizes: "192x192", type: "image/png" },
    { src: "/app-icon/512", sizes: "512x512", type: "image/png" },
  ]);
});
