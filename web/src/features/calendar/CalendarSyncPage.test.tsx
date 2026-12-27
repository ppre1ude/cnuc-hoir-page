import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CalendarSyncPage } from "./CalendarSyncPage";

const getCalendarFeed = vi.fn();
const issueCalendarFeed = vi.fn();
vi.mock("./calendarFeed", async (original) => ({
  ...await original<typeof import("./calendarFeed")>(),
  getCalendarFeed: () => getCalendarFeed(),
  issueCalendarFeed: () => issueCalendarFeed(),
}));

const address = (token: string) => `${window.location.origin}/api/v1/public/calendar/${token}.ics`;
const webcal = (token: string) => `webcal://${window.location.host}/api/v1/public/calendar/${token}.ics`;

beforeEach(() => { getCalendarFeed.mockReset(); issueCalendarFeed.mockReset(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("주소가 없으면 만들기 버튼만 보이고, 만들면 캘린더에 추가 링크가 나온다", async () => {
  getCalendarFeed.mockResolvedValue({ token: null });
  issueCalendarFeed.mockResolvedValue({ token: "T1" });
  render(<CalendarSyncPage />);
  fireEvent.click(await screen.findByRole("button", { name: "연결 주소 만들기" }));
  expect(await screen.findByRole("link", { name: "캘린더에 추가" })).toHaveAttribute("href", webcal("T1"));
  expect(screen.queryByRole("button", { name: "연결 주소 만들기" })).not.toBeInTheDocument();
});

test("주소가 있으면 주소 칸에 보이고, 복사하면 클립보드에 들어간다", async () => {
  getCalendarFeed.mockResolvedValue({ token: "T1" });
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(<CalendarSyncPage />);
  expect(await screen.findByLabelText("연결 주소")).toHaveValue(address("T1"));
  fireEvent.click(screen.getByRole("button", { name: "주소 복사" }));
  expect(await screen.findByText("주소를 복사했습니다.")).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(address("T1"));
});

test("복사가 막힌 브라우저에서는 직접 복사하라고 알린다", async () => {
  getCalendarFeed.mockResolvedValue({ token: "T1" });
  Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("막힘")) }, configurable: true });
  render(<CalendarSyncPage />);
  fireEvent.click(await screen.findByRole("button", { name: "주소 복사" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("주소를 복사하지 못했습니다.");
});

test("새 주소 받기는 한 번 되묻고, 취소하면 주소를 바꾸지 않는다", async () => {
  getCalendarFeed.mockResolvedValue({ token: "T1" });
  issueCalendarFeed.mockResolvedValue({ token: "T2" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<CalendarSyncPage />);
  fireEvent.click(await screen.findByRole("button", { name: "새 주소 받기" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(issueCalendarFeed).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "캘린더에 추가" })).toHaveAttribute("href", webcal("T1"));

  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "새 주소 받기" }));
  expect(await screen.findByDisplayValue(address("T2"))).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "캘린더에 추가" })).toHaveAttribute("href", webcal("T2"));
});

// 새 주소를 기다리는 사이에 복사한 것은 옛 주소입니다. 새 주소가 보이는 화면에 복사했다는 안내가 남으면 끊긴 주소를 붙여 넣게 됩니다.
test("새 주소를 받는 사이 옛 주소를 복사했으면, 새 주소에는 복사했다는 안내가 남지 않는다", async () => {
  getCalendarFeed.mockResolvedValue({ token: "T1" });
  let finish!: (feed: { token: string }) => void;
  issueCalendarFeed.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(<CalendarSyncPage />);
  fireEvent.click(await screen.findByRole("button", { name: "새 주소 받기" }));
  fireEvent.click(screen.getByRole("button", { name: "주소 복사" }));
  expect(await screen.findByText("주소를 복사했습니다.")).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(address("T1"));

  await act(async () => { finish({ token: "T2" }); });
  expect(await screen.findByDisplayValue(address("T2"))).toBeInTheDocument();
  expect(screen.queryByText("주소를 복사했습니다.")).not.toBeInTheDocument();

  // 새 주소를 복사하면 다시 안내합니다.
  fireEvent.click(screen.getByRole("button", { name: "주소 복사" }));
  expect(await screen.findByText("주소를 복사했습니다.")).toBeInTheDocument();
  expect(writeText).toHaveBeenLastCalledWith(address("T2"));
});

test("주소를 불러오지 못하면 알리고, 다시 시도하면 불러온다", async () => {
  getCalendarFeed.mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce({ token: "T1" });
  render(<CalendarSyncPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("캘린더 연결 주소를 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByRole("link", { name: "캘린더에 추가" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("주소를 만들지 못하면 알리고 버튼을 다시 누를 수 있다", async () => {
  getCalendarFeed.mockResolvedValue({ token: null });
  issueCalendarFeed.mockRejectedValue(new Error("실패"));
  render(<CalendarSyncPage />);
  fireEvent.click(await screen.findByRole("button", { name: "연결 주소 만들기" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("연결 주소를 만들지 못했습니다.");
  expect(screen.getByRole("button", { name: "연결 주소 만들기" })).toBeEnabled();
});
