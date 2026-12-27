import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { nav } from "../../test/navigation";
import { RecruitmentManager } from "./RecruitmentManager";

vi.mock("next/navigation", () => import("../../test/navigation"));
const getAdminRecruitments = vi.fn();
vi.mock("./recruit", async (original) => ({ ...await original<typeof import("./recruit")>(), getAdminRecruitments: () => getAdminRecruitments() }));

const item = (id: number, title: string, state: string, published: boolean, applicationCount: number) => ({
  id, title, state, published, applicationCount, locked: applicationCount > 0, opensAt: "2027-03-02T09:00:00Z", closesAt: "2027-03-12T14:59:00Z",
  intro: "", privacyNotice: "안내", questions: [], firstPassNotice: "", acceptNotice: "", rejectNotice: "", resultsPublishedAt: null,
});

beforeEach(() => { nav.reset(); nav.pathname = "/admin/recruitments"; getAdminRecruitments.mockReset(); });
afterEach(cleanup);

test("모집마다 지원서 화면으로 가는 링크, 상태, 초안 여부를 보여 준다", async () => {
  getAdminRecruitments.mockResolvedValue([item(4, "7기 단원 모집", "UPCOMING", false, 0), item(3, "6기 단원 모집", "OPEN", true, 12)]);
  render(<RecruitmentManager />);
  expect(await screen.findByRole("link", { name: "6기 단원 모집" })).toHaveAttribute("href", "/admin/recruitments/3");
  const rows = within(screen.getByRole("list", { name: "모집 목록" })).getAllByRole("listitem");
  expect(within(rows[0]).getByText("초안")).toBeInTheDocument();
  expect(within(rows[0]).getByText("예정")).toBeInTheDocument();
  expect(within(rows[1]).queryByText("초안")).not.toBeInTheDocument();
  expect(within(rows[1]).getByText("접수 중")).toBeInTheDocument();
  expect(within(rows[1]).getByText("지원서 12")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "새 모집 만들기" })).toHaveAttribute("href", "/admin/recruitments/new");
});

test("모집이 없으면 만들라고 안내한다", async () => {
  getAdminRecruitments.mockResolvedValue([]);
  render(<RecruitmentManager />);
  expect(await screen.findByText("만든 모집이 없습니다. 새 모집 만들기로 시작해 주세요.")).toBeInTheDocument();
});

test("만들거나 지우고 돌아오면 결과를 한 번 알리고 주소에서 지운다", async () => {
  getAdminRecruitments.mockResolvedValue([]);
  nav.search = "done=created";
  render(<RecruitmentManager />);
  expect(await screen.findByText("모집을 만들었습니다.")).toBeInTheDocument();
  await waitFor(() => expect(nav.replaced).toContain("/admin/recruitments"));
});

// done 값으로 __proto__가 오면 안내문 대신 객체가 나와, 그대로 그리다가 화면이 깨집니다.
test("모르는 done 값은 무시하고 목록을 그대로 보여 준다", async () => {
  getAdminRecruitments.mockResolvedValue([item(3, "6기 단원 모집", "OPEN", true, 1)]);
  nav.search = "done=__proto__";
  render(<RecruitmentManager />);
  expect(await screen.findByRole("link", { name: "6기 단원 모집" })).toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("목록을 받지 못하면 알리고 다시 시도한다", async () => {
  getAdminRecruitments.mockRejectedValueOnce(new Error("실패")).mockResolvedValueOnce([item(3, "6기 단원 모집", "OPEN", true, 1)]);
  render(<RecruitmentManager />);
  expect(await screen.findByRole("alert")).toHaveTextContent("모집 목록을 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByRole("link", { name: "6기 단원 모집" })).toBeInTheDocument();
});
