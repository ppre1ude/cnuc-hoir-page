import { expect, test } from "vitest";
import { calendarAddress, webcalAddress } from "./calendarFeed";

test("구독 주소는 사이트와 같은 출처의 공개 경로다", () => {
  expect(calendarAddress("https://cnuchoir.com", "abc_-123")).toBe("https://cnuchoir.com/api/v1/public/calendar/abc_-123.ics");
});

test("아이폰과 맥이 구독으로 여는 주소는 앞머리만 webcal로 바꾼 것이다", () => {
  expect(webcalAddress("https://cnuchoir.com/api/v1/public/calendar/abc.ics")).toBe("webcal://cnuchoir.com/api/v1/public/calendar/abc.ics");
  expect(webcalAddress("http://localhost:3000/api/v1/public/calendar/abc.ics")).toBe("webcal://localhost:3000/api/v1/public/calendar/abc.ics");
});
