import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { nav } from "../../test/navigation";
import { FaqManager } from "./FaqManager";

vi.mock("next/navigation", () => import("../../test/navigation"));
const getAdminFaqs = vi.fn();
const reorderFaqs = vi.fn();
vi.mock("./faqs", async (original) => ({
  ...await original<typeof import("./faqs")>(),
  getAdminFaqs: () => getAdminFaqs(),
  reorderFaqs: (ids: number[]) => reorderFaqs(ids),
}));

const faq = (id: number, question: string, published = true) =>
  ({ id, question, answer: "답", published, updatedAt: "2026-12-27T00:00:00Z", updatedBy: "운영진" });
const three = [faq(1, "지원 자격이 있나요?"), faq(2, "회비가 있나요?", false), faq(3, "연습은 언제 하나요?")];
const questions = () => within(screen.getByRole("list", { name: "질문 목록" })).getAllByRole("link").map((link) => link.textContent);

beforeEach(() => {
  nav.reset(); nav.pathname = "/admin/faqs";
  getAdminFaqs.mockReset(); reorderFaqs.mockReset();
  getAdminFaqs.mockResolvedValue(three);
  reorderFaqs.mockResolvedValue(undefined);
});
afterEach(cleanup);

test("질문마다 수정 화면으로 가는 링크와 게시 상태를 보여 준다", async () => {
  render(<FaqManager />);
  expect(await screen.findByRole("link", { name: "회비가 있나요?" })).toHaveAttribute("href", "/admin/faqs/2");
  const rows = within(screen.getByRole("list", { name: "질문 목록" })).getAllByRole("listitem");
  expect(rows.map((row) => within(row).getByText(/^(게시|초안)$/).textContent)).toEqual(["게시", "초안", "게시"]);
  expect(screen.getByRole("link", { name: "새 질문 쓰기" })).toHaveAttribute("href", "/admin/faqs/new");
});

test("아래로를 누르면 순서를 바꿔 저장하고, 맨 위와 맨 아래는 더 옮길 수 없다", async () => {
  render(<FaqManager />);
  fireEvent.click(await screen.findByRole("button", { name: "지원 자격이 있나요? 아래로" }));
  await waitFor(() => expect(reorderFaqs).toHaveBeenCalledWith([2, 1, 3]));
  expect(questions()).toEqual(["회비가 있나요?", "지원 자격이 있나요?", "연습은 언제 하나요?"]);
  await waitFor(() => expect(screen.getByRole("button", { name: "회비가 있나요? 위로" })).toBeDisabled());
  expect(screen.getByRole("button", { name: "연습은 언제 하나요? 아래로" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "지원 자격이 있나요? 위로" })).toBeEnabled();
});

test("순서를 저장하지 못하면 알리고 서버의 순서로 되돌린다", async () => {
  reorderFaqs.mockRejectedValue(new Error("충돌"));
  render(<FaqManager />);
  fireEvent.click(await screen.findByRole("button", { name: "지원 자격이 있나요? 아래로" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("순서를 바꾸지 못했습니다.");
  await waitFor(() => expect(getAdminFaqs).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(questions()).toEqual(["지원 자격이 있나요?", "회비가 있나요?", "연습은 언제 하나요?"]));
});

// 되돌릴 순서를 받지 못했는데 눌러서 바꾼 순서를 그대로 두면, 저장되지 않은 순서를 저장된 것으로 알게 됩니다.
test("순서도 저장하지 못하고 목록도 다시 받지 못하면, 바꾼 순서를 남기지 않고 다시 시도를 보여 준다", async () => {
  reorderFaqs.mockRejectedValue(new Error("충돌"));
  getAdminFaqs.mockResolvedValueOnce(three).mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce(three);
  render(<FaqManager />);
  fireEvent.click(await screen.findByRole("button", { name: "지원 자격이 있나요? 아래로" }));
  expect(await screen.findByText(/질문 목록을 불러오지 못했습니다/)).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "질문 목록" })).not.toBeInTheDocument();
  // 다시 받지 못했는데 다시 불러왔다고 말하지 않습니다.
  expect(screen.queryByText(/다시 불러왔습니다/)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await waitFor(() => expect(questions()).toEqual(["지원 자격이 있나요?", "회비가 있나요?", "연습은 언제 하나요?"]));
});

// done 값으로 __proto__가 오면 안내문 대신 객체가 나와, 그대로 그리다가 화면이 깨집니다.
test("모르는 done 값은 무시하고 목록을 그대로 보여 준다", async () => {
  nav.search = "done=__proto__";
  render(<FaqManager />);
  expect(await screen.findByRole("link", { name: "회비가 있나요?" })).toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("질문이 없으면 첫 질문을 쓰라고 안내한다", async () => {
  getAdminFaqs.mockResolvedValue([]);
  render(<FaqManager />);
  expect(await screen.findByText("작성된 질문이 없습니다. 새 질문 쓰기로 첫 질문을 올려 주세요.")).toBeInTheDocument();
});

test("작성 화면에서 돌아오면 결과를 한 번 알리고 주소에서 지운다", async () => {
  nav.search = "done=published";
  render(<FaqManager />);
  expect(await screen.findByText("질문을 게시했습니다.")).toBeInTheDocument();
  await waitFor(() => expect(nav.replaced).toContain("/admin/faqs"));
});

test("목록을 받지 못하면 알리고 다시 시도한다", async () => {
  getAdminFaqs.mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce(three);
  render(<FaqManager />);
  expect(await screen.findByRole("alert")).toHaveTextContent("질문 목록을 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByRole("link", { name: "회비가 있나요?" })).toBeInTheDocument();
});
