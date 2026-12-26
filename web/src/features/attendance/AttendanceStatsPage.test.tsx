import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AttendanceStatsPage } from "./AttendanceStatsPage";

const getAdminAttendanceSummary = vi.fn();
vi.mock("./attendanceSummary", async (original) => ({
  ...await original<typeof import("./attendanceSummary")>(),
  getAdminAttendanceSummary: (...args: unknown[]) => getAdminAttendanceSummary(...args),
}));

const rows = [
  { memberId: 1, name: "가은", part: "ALTO", cohort: 5, memberType: "ACTIVE", checkedIn: 8, late: 2, missed: 0 },
  { memberId: 2, name: "나래", part: "TENOR", cohort: 3, memberType: "ACTIVE", checkedIn: 5, late: 0, missed: 5 },
  { memberId: 3, name: "다온", part: null, cohort: null, memberType: "OB", checkedIn: 0, late: 1, missed: 0 },
];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-27T03:00:00Z"));
  getAdminAttendanceSummary.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

// 머리 줄을 뺀 표의 줄을 "이름 | 출석 | 지각 | 미출석 | 출석률"로 읽습니다.
const body = () => screen.getAllByRole("row").slice(1).map((row) =>
  [within(row).getByRole("rowheader").textContent, ...within(row).getAllByRole("cell").map((cell) => cell.textContent)].join(" | "));

test("지금 학기의 단원별 횟수와 출석률을 표로 보여 준다", async () => {
  getAdminAttendanceSummary.mockResolvedValue(rows);
  render(<AttendanceStatsPage />);
  expect(await screen.findByRole("table", { name: "단원별 연습 출석" })).toBeInTheDocument();
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["단원", "출석", "지각", "미출석", "출석률"]);
  expect(body()).toEqual(["가은알토 5기 | 8 | 2 | 0 | 100%", "나래테너 3기 | 5 | 0 | 5 | 50%", "다온OB | 0 | 1 | 0 | 100%"]);
  expect(getAdminAttendanceSummary).toHaveBeenCalledWith({ from: "2026-09", to: "2027-02" });
});

test("정렬을 바꾸면 미출석이 많은 단원이 위로 온다", async () => {
  getAdminAttendanceSummary.mockResolvedValue(rows);
  render(<AttendanceStatsPage />);
  await screen.findByRole("table");
  fireEvent.change(screen.getByLabelText("정렬"), { target: { value: "missed" } });
  expect(body().map((line) => line.slice(0, 2))).toEqual(["나래", "가은", "다온"]);
});

test("기간을 바꾸면 그 기간으로 다시 받는다", async () => {
  getAdminAttendanceSummary.mockResolvedValue(rows);
  render(<AttendanceStatsPage />);
  await screen.findByRole("table");
  fireEvent.change(screen.getByLabelText("시작 달"), { target: { value: "2026-03" } });
  await waitFor(() => expect(getAdminAttendanceSummary).toHaveBeenLastCalledWith({ from: "2026-03", to: "2027-02" }));
});

test("출석을 받은 연습이 없으면 표 대신 안내를 보여 준다", async () => {
  getAdminAttendanceSummary.mockResolvedValue([{ ...rows[0], checkedIn: 0, late: 0, missed: 0 }]);
  render(<AttendanceStatsPage />);
  expect(await screen.findByText("이 기간에 출석을 받은 연습이 없습니다.")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

test("불러오지 못하면 알리고, 다시 시도하면 표를 보여 준다", async () => {
  getAdminAttendanceSummary.mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce(rows);
  render(<AttendanceStatsPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("출석 통계를 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByRole("table")).toBeInTheDocument();
});
