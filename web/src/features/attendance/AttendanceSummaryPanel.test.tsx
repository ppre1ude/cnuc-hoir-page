import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AttendanceSummaryPanel } from "./AttendanceSummaryPanel";

const getMyAttendanceSummary = vi.fn();
vi.mock("./attendanceSummary", async (original) => ({
  ...await original<typeof import("./attendanceSummary")>(),
  getMyAttendanceSummary: (...args: unknown[]) => getMyAttendanceSummary(...args),
}));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-27T03:00:00Z"));
  getMyAttendanceSummary.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const cell = (label: string) => within(screen.getByRole("region", { name: "연습 출석 요약" })).getByText(label).parentElement;

test("지금 학기의 출석, 지각, 미출석과 출석률을 보여 준다", async () => {
  getMyAttendanceSummary.mockResolvedValue({ checkedIn: 12, late: 2, missed: 1 });
  render(<AttendanceSummaryPanel />);
  await waitFor(() => expect(cell("출석률")).toHaveTextContent("93%"));
  expect(cell("출석")).toHaveTextContent("12");
  expect(cell("지각")).toHaveTextContent("2");
  expect(cell("미출석")).toHaveTextContent("1");
  expect(getMyAttendanceSummary).toHaveBeenCalledWith({ from: "2026-09", to: "2027-02" });
  expect(screen.getByLabelText("시작 달")).toHaveValue("2026-09");
  expect(screen.getByLabelText("끝 달")).toHaveValue("2027-02");
});

test("기간을 바꾸면 그 기간으로 다시 받는다", async () => {
  getMyAttendanceSummary.mockResolvedValueOnce({ checkedIn: 12, late: 2, missed: 1 }).mockResolvedValueOnce({ checkedIn: 30, late: 0, missed: 0 });
  render(<AttendanceSummaryPanel />);
  await waitFor(() => expect(cell("출석률")).toHaveTextContent("93%"));
  fireEvent.change(screen.getByLabelText("시작 달"), { target: { value: "2026-03" } });
  await waitFor(() => expect(cell("출석")).toHaveTextContent("30"));
  expect(getMyAttendanceSummary).toHaveBeenLastCalledWith({ from: "2026-03", to: "2027-02" });
});

test("시작 달을 끝 달보다 뒤로 고르면 끝 달이 따라온다", async () => {
  getMyAttendanceSummary.mockResolvedValue({ checkedIn: 1, late: 0, missed: 0 });
  render(<AttendanceSummaryPanel />);
  fireEvent.change(screen.getByLabelText("끝 달"), { target: { value: "2026-10" } });
  fireEvent.change(screen.getByLabelText("시작 달"), { target: { value: "2026-12" } });
  await waitFor(() => expect(getMyAttendanceSummary).toHaveBeenLastCalledWith({ from: "2026-12", to: "2026-12" }));
  expect(screen.getByLabelText("끝 달")).toHaveValue("2026-12");
});

test("센 연습이 없으면 출석률 자리에 기록이 없다고 적는다", async () => {
  getMyAttendanceSummary.mockResolvedValue({ checkedIn: 0, late: 0, missed: 0 });
  render(<AttendanceSummaryPanel />);
  await waitFor(() => expect(cell("출석률")).toHaveTextContent("기록 없음"));
  expect(cell("출석률")).not.toHaveTextContent("%");
});

test("요약을 불러오지 못하면 알리고, 다시 시도하면 보여 준다", async () => {
  getMyAttendanceSummary.mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce({ checkedIn: 4, late: 0, missed: 0 });
  render(<AttendanceSummaryPanel />);
  expect(await screen.findByRole("alert")).toHaveTextContent("출석 요약을 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await waitFor(() => expect(cell("출석률")).toHaveTextContent("100%"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

// 서버는 2년을 넘는 기간을 거절합니다. 고를 수 있는 달은 그보다 길게 이어지므로 화면이 먼저 맞춰 줍니다.
test("기간이 두 해를 넘지 않게 다른 쪽 달이 따라온다", async () => {
  getMyAttendanceSummary.mockResolvedValue({ checkedIn: 1, late: 0, missed: 0 });
  render(<AttendanceSummaryPanel />);
  fireEvent.change(screen.getByLabelText("시작 달"), { target: { value: "2024-12" } });
  await waitFor(() => expect(getMyAttendanceSummary).toHaveBeenLastCalledWith({ from: "2024-12", to: "2026-11" }));
  expect(screen.getByLabelText("끝 달")).toHaveValue("2026-11");
  fireEvent.change(screen.getByLabelText("끝 달"), { target: { value: "2027-02" } });
  await waitFor(() => expect(getMyAttendanceSummary).toHaveBeenLastCalledWith({ from: "2025-03", to: "2027-02" }));
  expect(screen.getByLabelText("시작 달")).toHaveValue("2025-03");
});
