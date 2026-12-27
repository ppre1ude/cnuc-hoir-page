import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SLOW_MESSAGE } from "../auth/WaitingScore";
import { FaqList } from "./FaqList";

const getPublicFaqs = vi.fn();
vi.mock("./faqs", async (original) => ({ ...await original<typeof import("./faqs")>(), getPublicFaqs: () => getPublicFaqs() }));

beforeEach(() => { getPublicFaqs.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("받는 동안에는 질문이 없다고 하지 않는다", () => {
  getPublicFaqs.mockReturnValue(new Promise(() => {}));
  render(<FaqList />);
  expect(screen.getByRole("status")).toHaveTextContent("질문을 불러오는 중입니다.");
  expect(screen.queryByText("등록된 질문이 없습니다.")).not.toBeInTheDocument();
});

test("질문마다 눌러 펼치는 묶음이고, 답의 줄바꿈과 주소 링크를 살린다", async () => {
  getPublicFaqs.mockResolvedValue([
    { id: 1, question: "지원 자격이 있나요?", answer: "재학생이면 됩니다.\n자세한 안내 https://cnuchoir.com/faq 참고" },
    { id: 2, question: "회비가 있나요?", answer: "학기마다 걷습니다." },
  ]);
  render(<FaqList />);
  const items = await screen.findAllByRole("group");
  expect(items.map((item) => within(item).getAllByText(/\?$/)[0].textContent)).toEqual(["지원 자격이 있나요?", "회비가 있나요?"]);
  expect(within(items[0]).getByText(/재학생이면 됩니다/)).toBeInTheDocument();
  expect(within(items[0]).getByRole("link", { name: "https://cnuchoir.com/faq", hidden: true })).toHaveAttribute("href", "https://cnuchoir.com/faq");
  // 처음에는 접혀 있습니다.
  expect(items[0]).not.toHaveAttribute("open");
});

test("게시된 질문이 없으면 없다고 알린다", async () => {
  getPublicFaqs.mockResolvedValue([]);
  render(<FaqList />);
  expect(await screen.findByText("등록된 질문이 없습니다.")).toBeInTheDocument();
});

test("받지 못하면 알리고, 다시 시도하면 보여 준다", async () => {
  getPublicFaqs.mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce([{ id: 2, question: "회비가 있나요?", answer: "학기마다 걷습니다." }]);
  render(<FaqList />);
  expect(await screen.findByRole("alert")).toHaveTextContent("질문을 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText("회비가 있나요?")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("3초 넘게 걸리면 서버를 깨우는 중이라고 같은 알림 영역으로 알린다", () => {
  vi.useFakeTimers();
  getPublicFaqs.mockReturnValue(new Promise(() => {}));
  render(<FaqList />);
  const status = screen.getByRole("status");
  act(() => { vi.advanceTimersByTime(2999); });
  expect(screen.queryByText(SLOW_MESSAGE)).not.toBeInTheDocument();
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.getByRole("status")).toBe(status);
  expect(status).toHaveTextContent(SLOW_MESSAGE);
  expect(screen.getByText(SLOW_MESSAGE, { selector: "p" })).toBeInTheDocument();
});
