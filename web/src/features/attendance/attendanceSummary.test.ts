import { expect, test } from "vitest";
import { attendanceRate, currentTerm, monthLabel, monthOptions, periodBounds, sortSummaries, type MemberAttendanceSummary } from "./attendanceSummary";

test("출석률은 지각을 출석에 넣어 계산하고, 빠진 적이 있으면 100으로 올리지 않는다", () => {
  expect(attendanceRate({ checkedIn: 12, late: 2, missed: 1 })).toBe(93);
  expect(attendanceRate({ checkedIn: 199, late: 0, missed: 1 })).toBe(99);
  expect(attendanceRate({ checkedIn: 3, late: 1, missed: 0 })).toBe(100);
});

// 29를 50으로 먼저 나누고 100을 곱하면 57.99999999999999가 되어, 내림하면 58이 아니라 57이 됩니다.
test("딱 떨어지는 출석률이 소수 계산 오차로 하나 낮게 나오지 않는다", () => {
  expect(attendanceRate({ checkedIn: 29, late: 0, missed: 21 })).toBe(58);
  expect(attendanceRate({ checkedIn: 28, late: 1, missed: 21 })).toBe(58);
});

test("센 연습이 없으면 출석률이 없다", () => {
  expect(attendanceRate({ checkedIn: 0, late: 0, missed: 0 })).toBeNull();
});

test("처음 고르는 기간은 한국 시간 기준 지금 학기다", () => {
  expect(currentTerm(new Date("2026-12-27T03:00:00Z"))).toEqual({ from: "2026-09", to: "2027-02" });
  expect(currentTerm(new Date("2027-01-15T03:00:00Z"))).toEqual({ from: "2026-09", to: "2027-02" });
  expect(currentTerm(new Date("2027-05-10T03:00:00Z"))).toEqual({ from: "2027-03", to: "2027-08" });
  // 한국 시간으로는 이미 3월 1일입니다.
  expect(currentTerm(new Date("2027-02-28T15:30:00Z"))).toEqual({ from: "2027-03", to: "2027-08" });
});

test("고를 수 있는 달은 창단한 달부터 지금 학기 끝까지 빠짐없이 이어진다", () => {
  const months = monthOptions(new Date("2026-12-27T03:00:00Z"));
  expect(months[0]).toBe("2024-12");
  expect(months.at(-1)).toBe("2027-02");
  expect(months).toHaveLength(27);
  expect(months.slice(0, 3)).toEqual(["2024-12", "2025-01", "2025-02"]);
});

test("달 이름은 연도와 달로 적는다", () => {
  expect(monthLabel("2026-09")).toBe("2026년 9월");
});

test("기간은 시작 달의 첫날부터 끝 달의 다음 달 첫날 전까지다", () => {
  expect(periodBounds({ from: "2026-09", to: "2027-02" })).toEqual({ from: "2026-08-31T15:00:00.000Z", to: "2027-02-28T15:00:00.000Z" });
  expect(periodBounds({ from: "2026-12", to: "2026-12" })).toEqual({ from: "2026-11-30T15:00:00.000Z", to: "2026-12-31T15:00:00.000Z" });
});

const row = (name: string, checkedIn: number, late: number, missed: number): MemberAttendanceSummary =>
  ({ memberId: name.charCodeAt(0), name, part: "ALTO", cohort: 5, memberType: "ACTIVE", checkedIn, late, missed });

test("정렬은 고른 기준이 큰 순서이고, 같으면 받은 순서(이름순)를 지킨다", () => {
  const rows = [row("가은", 8, 2, 0), row("나래", 5, 0, 5), row("다온", 0, 0, 0), row("라희", 6, 3, 1)];
  const names = (sorted: MemberAttendanceSummary[]) => sorted.map((item) => item.name);
  expect(names(sortSummaries(rows, "name"))).toEqual(["가은", "나래", "다온", "라희"]);
  expect(names(sortSummaries(rows, "missed"))).toEqual(["나래", "라희", "가은", "다온"]);
  expect(names(sortSummaries(rows, "late"))).toEqual(["라희", "가은", "나래", "다온"]);
  // 센 연습이 없는 단원은 출석률이 없어 맨 뒤로 갑니다.
  expect(names(sortSummaries(rows, "rate"))).toEqual(["나래", "라희", "가은", "다온"]);
});
