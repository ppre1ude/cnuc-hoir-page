import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiRequestError } from "../../lib/api";
import { FaqEdit } from "./FaqEdit";

vi.mock("next/navigation", () => import("../../test/navigation"));
const getAdminFaq = vi.fn();
vi.mock("./faqs", async (original) => ({ ...await original<typeof import("./faqs")>(), getAdminFaq: (id: number) => getAdminFaq(id) }));

const saved = { id: 7, question: "회비가 있나요?", answer: "학기마다 걷습니다.", published: true, updatedAt: "2026-12-27T00:00:00Z", updatedBy: "운영진" };
beforeEach(() => { getAdminFaq.mockReset(); });
afterEach(cleanup);

test("질문을 받아 수정 폼에 채운다", async () => {
  getAdminFaq.mockResolvedValue(saved);
  render(<FaqEdit faqId={7} />);
  expect(await screen.findByLabelText("질문")).toHaveValue("회비가 있나요?");
  expect(getAdminFaq).toHaveBeenCalledWith(7);
});

test("지워진 질문이면 찾을 수 없다고 알리고 목록으로 가는 길을 준다", async () => {
  getAdminFaq.mockRejectedValue(new ApiRequestError(404, "FAQ_NOT_FOUND", "질문을 찾을 수 없습니다."));
  render(<FaqEdit faqId={7} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("질문을 찾을 수 없습니다.");
  expect(screen.getByRole("link", { name: "FAQ 관리로" })).toHaveAttribute("href", "/admin/faqs");
});

test("받지 못하면 다시 시도할 수 있다", async () => {
  getAdminFaq.mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce(saved);
  render(<FaqEdit faqId={7} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("질문을 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByLabelText("질문")).toHaveValue("회비가 있나요?");
});
