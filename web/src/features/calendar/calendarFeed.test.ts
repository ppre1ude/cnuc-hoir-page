import { beforeEach, expect, test, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("../../lib/api", async (original) => ({ ...await original<typeof import("../../lib/api")>(), apiRequest: (...args: unknown[]) => apiRequest(...args) }));

import { calendarAddress, getCalendarFeed, webcalAddress } from "./calendarFeed";

beforeEach(() => { apiRequest.mockReset(); });

test("구독 주소는 사이트와 같은 출처의 공개 경로다", () => {
  expect(calendarAddress("https://cnuchoir.com", "abc_-123")).toBe("https://cnuchoir.com/api/v1/public/calendar/abc_-123.ics");
});

test("아이폰과 맥이 구독으로 여는 주소는 앞머리만 webcal로 바꾼 것이다", () => {
  expect(webcalAddress("https://cnuchoir.com/api/v1/public/calendar/abc.ics")).toBe("webcal://cnuchoir.com/api/v1/public/calendar/abc.ics");
  expect(webcalAddress("http://localhost:3000/api/v1/public/calendar/abc.ics")).toBe("webcal://localhost:3000/api/v1/public/calendar/abc.ics");
});

// 다른 기기에서 새 주소를 받으면 이 기기가 1분 동안 기억하는 주소는 이미 끊긴 주소입니다.
test("연결 주소는 기억해 둔 응답을 쓰지 않고 매번 새로 받는다", async () => {
  apiRequest.mockResolvedValue({ token: "T2" });
  await expect(getCalendarFeed()).resolves.toEqual({ token: "T2" });
  expect(apiRequest).toHaveBeenCalledWith("/calendar-feed", { cache: "no-store" });
});
