import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { nav } from "../../test/navigation";
import { FaqForm } from "./FaqForm";

vi.mock("next/navigation", () => import("../../test/navigation"));
const createFaq = vi.fn();
const updateFaq = vi.fn();
const deleteFaq = vi.fn();
vi.mock("./faqs", async (original) => ({
  ...await original<typeof import("./faqs")>(),
  createFaq: (...args: unknown[]) => createFaq(...args),
  updateFaq: (...args: unknown[]) => updateFaq(...args),
  deleteFaq: (...args: unknown[]) => deleteFaq(...args),
}));

const saved = (published: boolean) => ({ id: 7, question: "회비가 있나요?", answer: "학기마다 걷습니다.", published, updatedAt: "2026-12-27T00:00:00Z", updatedBy: "운영진" });
function fill(question: string, answer: string) {
  fireEvent.change(screen.getByLabelText("질문"), { target: { value: question } });
  fireEvent.change(screen.getByLabelText("답변"), { target: { value: answer } });
}

beforeEach(() => {
  nav.reset(); nav.pathname = "/admin/faqs/new";
  createFaq.mockReset(); updateFaq.mockReset(); deleteFaq.mockReset();
  createFaq.mockResolvedValue(saved(true)); updateFaq.mockResolvedValue(saved(true)); deleteFaq.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("새 질문은 질문과 답을 적어야 저장할 수 있고, 게시하기를 누르면 게시로 저장한다", async () => {
  render(<FaqForm />);
  expect(screen.getByRole("button", { name: "게시하기" })).toBeDisabled();
  fill("  회비가 있나요?  ", "학기마다 걷습니다.");
  fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/faqs?done=published"]));
  expect(createFaq).toHaveBeenCalledWith({ question: "회비가 있나요?", answer: "학기마다 걷습니다.", published: true });
});

test("초안으로 저장을 누르면 공개하지 않고 저장한다", async () => {
  render(<FaqForm />);
  fill("회비가 있나요?", "학기마다 걷습니다.");
  fireEvent.click(screen.getByRole("button", { name: "초안으로 저장" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/faqs?done=draft"]));
  expect(createFaq).toHaveBeenCalledWith({ question: "회비가 있나요?", answer: "학기마다 걷습니다.", published: false });
});

test("게시 중인 질문을 고치면 게시 상태를 지킨 채 저장한다", async () => {
  render(<FaqForm faq={saved(true)} />);
  expect(screen.getByLabelText("질문")).toHaveValue("회비가 있나요?");
  fireEvent.change(screen.getByLabelText("답변"), { target: { value: "고친 답" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/faqs?done=saved"]));
  expect(updateFaq).toHaveBeenCalledWith(7, { question: "회비가 있나요?", answer: "고친 답", published: true });
});

test("게시 중인 질문은 초안으로 내릴 수 있고, 초안은 게시할 수 있다", async () => {
  const { unmount } = render(<FaqForm faq={saved(true)} />);
  fireEvent.click(screen.getByRole("button", { name: "초안으로 내리기" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/faqs?done=draft"]));
  expect(updateFaq).toHaveBeenLastCalledWith(7, expect.objectContaining({ published: false }));
  unmount();
  nav.reset();
  render(<FaqForm faq={saved(false)} />);
  fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/faqs?done=published"]));
  expect(updateFaq).toHaveBeenLastCalledWith(7, expect.objectContaining({ published: true }));
});

test("삭제는 한 번 되묻고, 취소하면 지우지 않는다", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<FaqForm faq={saved(true)} />);
  fireEvent.click(screen.getByRole("button", { name: "삭제" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(deleteFaq).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "삭제" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/faqs?done=deleted"]));
  expect(deleteFaq).toHaveBeenCalledWith(7);
});

test("새 질문 화면에는 삭제가 없다", () => {
  render(<FaqForm />);
  expect(screen.queryByRole("button", { name: "삭제" })).not.toBeInTheDocument();
});

test("저장하지 못하면 알리고 다시 누를 수 있다", async () => {
  createFaq.mockRejectedValue(new Error("실패"));
  render(<FaqForm />);
  fill("회비가 있나요?", "학기마다 걷습니다.");
  fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("질문을 저장하지 못했습니다.");
  expect(screen.getByRole("button", { name: "게시하기" })).toBeEnabled();
  expect(nav.pushed).toEqual([]);
});
