import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { choirChannels } from "./choirProfile";
import { PublicNav } from "./PublicNav";

const getPublicFaqs = vi.fn();
vi.mock("../faq/faqs", () => ({ getPublicFaqs: () => getPublicFaqs() }));
const getCurrentRecruitment = vi.fn();
vi.mock("../recruit/recruit", () => ({ getCurrentRecruitment: () => getCurrentRecruitment() }));

// jsdom은 닫힌 popover를 숨기기만 하고 열지도, 데스크톱 CSS로 펼치지도 못해 숨은 요소까지 찾습니다. 보이는지는 브라우저에서 확인합니다.
const hidden = true;
const links = () => within(screen.getByRole("navigation", { hidden })).getAllByRole("link", { hidden }).map((a) => [a.textContent, a.getAttribute("href")]);

beforeEach(() => {
  getPublicFaqs.mockReset(); getPublicFaqs.mockResolvedValue([]);
  getCurrentRecruitment.mockReset(); getCurrentRecruitment.mockResolvedValue(null);
});
afterEach(cleanup);

it("무대, 지원하기, 단원 로그인 순서로 링크를 둔다", async () => {
  render(<PublicNav />);
  await waitFor(() => expect(getPublicFaqs).toHaveBeenCalled());
  expect(links()).toEqual([["무대", "/stage"], ["지원하기", choirChannels.application], ["단원 로그인", "/login"]]);
  expect(screen.getByRole("link", { name: "지원하기", hidden })).toHaveAttribute("data-public-nav", "apply");
});

it("게시된 질문이 있으면 무대 다음에 FAQ 링크가 생긴다", async () => {
  getPublicFaqs.mockResolvedValue([{ id: 1, question: "질문", answer: "답" }]);
  render(<PublicNav />);
  expect(await screen.findByRole("link", { name: "FAQ", hidden })).toHaveAttribute("href", "/faq");
  expect(links().map(([text]) => text)).toEqual(["무대", "FAQ", "지원하기", "단원 로그인"]);
});

it("질문을 받지 못하면 FAQ 링크 없이 그대로 둔다", async () => {
  getPublicFaqs.mockRejectedValue(new Error("실패"));
  render(<PublicNav />);
  await waitFor(() => expect(getPublicFaqs).toHaveBeenCalled());
  expect(screen.queryByRole("link", { name: "FAQ", hidden })).not.toBeInTheDocument();
});

it("휴대폰 메뉴 버튼이 링크 묶음을 연다", () => {
  render(<PublicNav />);
  const nav = screen.getByRole("navigation", { hidden });
  expect(nav).toHaveAttribute("aria-label", "메뉴");
  expect(nav).toHaveAttribute("popover", "auto");
  expect(screen.getByRole("button", { name: "메뉴" })).toHaveAttribute("popovertarget", nav.id);
});

it("무대 페이지에서는 무대 링크가 지금 페이지임을 알린다", () => {
  render(<PublicNav current="stage" />);
  expect(screen.getByRole("link", { name: "무대", hidden })).toHaveAttribute("aria-current", "page");
});

it("FAQ 페이지에서는 받기 전부터 FAQ 링크가 지금 페이지로 보인다", () => {
  getPublicFaqs.mockReturnValue(new Promise(() => {}));
  render(<PublicNav current="faq" />);
  expect(screen.getByRole("link", { name: "FAQ", hidden })).toHaveAttribute("aria-current", "page");
});

const recruitment = { id: 3, title: "6기 단원 모집", opensAt: "2027-03-02T09:00:00Z", closesAt: "2027-03-12T14:59:00Z", state: "OPEN", intro: "" };

it("포털에 게시된 모집이 없으면 지원하기는 지금처럼 구글 폼을 새 창으로 연다", async () => {
  render(<PublicNav />);
  await waitFor(() => expect(getCurrentRecruitment).toHaveBeenCalled());
  const apply = screen.getByRole("link", { name: "지원하기", hidden });
  expect(apply).toHaveAttribute("href", choirChannels.application);
  expect(apply).toHaveAttribute("target", "_blank");
});

it("포털에 게시된 모집이 있으면 지원하기가 지원 페이지로 간다", async () => {
  getCurrentRecruitment.mockResolvedValue(recruitment);
  render(<PublicNav />);
  await waitFor(() => expect(screen.getByRole("link", { name: "지원하기", hidden })).toHaveAttribute("href", "/apply"));
  expect(screen.getByRole("link", { name: "지원하기", hidden })).not.toHaveAttribute("target");
});

it("모집을 확인하지 못하면 지원하기는 구글 폼 그대로다", async () => {
  getCurrentRecruitment.mockRejectedValue(new Error("실패"));
  render(<PublicNav />);
  await waitFor(() => expect(getCurrentRecruitment).toHaveBeenCalled());
  expect(screen.getByRole("link", { name: "지원하기", hidden })).toHaveAttribute("href", choirChannels.application);
});

it("지원 페이지에서는 받기 전부터 지원하기가 지금 페이지다", () => {
  getCurrentRecruitment.mockReturnValue(new Promise(() => {}));
  render(<PublicNav current="apply" />);
  const apply = screen.getByRole("link", { name: "지원하기", hidden });
  expect(apply).toHaveAttribute("href", "/apply");
  expect(apply).toHaveAttribute("aria-current", "page");
});
