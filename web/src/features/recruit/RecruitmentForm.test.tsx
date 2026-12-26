import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { nav } from "../../test/navigation";
import { RecruitmentForm } from "./RecruitmentForm";
import type { AdminRecruitment } from "./recruit";

vi.mock("next/navigation", () => import("../../test/navigation"));
const api = vi.hoisted(() => ({ createRecruitment: vi.fn(), updateRecruitment: vi.fn(), deleteRecruitment: vi.fn() }));
vi.mock("./recruit", async (original) => ({ ...await original<typeof import("./recruit")>(), ...api }));

const saved = (patch: Partial<AdminRecruitment> = {}): AdminRecruitment => ({
  id: 3, title: "6기 단원 모집", opensAt: "2027-03-02T09:00:00Z", closesAt: "2027-03-12T14:59:00Z", intro: "안내문", privacyNotice: "수집 항목 안내",
  questions: ["지원 동기", "노래 경험"], firstPassNotice: "면접 안내", acceptNotice: "첫 연습 안내", rejectNotice: "", published: true,
  state: "OPEN", applicationCount: 0, locked: false, resultsPublishedAt: null, ...patch,
});
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  nav.reset(); nav.pathname = "/admin/recruitments/new";
  Object.values(api).forEach((mock) => mock.mockReset());
  api.createRecruitment.mockResolvedValue(saved()); api.updateRecruitment.mockResolvedValue(saved()); api.deleteRecruitment.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("새 모집은 개인정보 안내문이 채워져 있고, 질문을 더해 게시하면 한국 시간을 맞춰 보낸다", async () => {
  render(<RecruitmentForm />);
  expect((screen.getByLabelText("개인정보 수집 안내문") as HTMLTextAreaElement).value).toContain("수집 항목");
  expect(screen.getByRole("button", { name: "게시하기" })).toBeDisabled();
  change("제목", " 6기 단원 모집 ");
  change("접수 시작 (한국 시간)", "2027-03-02T18:00");
  change("접수 마감 (한국 시간)", "2027-03-12T23:59");
  change("모집 안내문", "함께 노래할 단원을 모집합니다.");
  fireEvent.click(screen.getByRole("button", { name: "질문 더하기" }));
  change("질문 1", " 지원 동기 ");
  fireEvent.click(screen.getByRole("button", { name: "질문 더하기" }));
  change("질문 2", "노래 경험");
  fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/recruitments?done=created"]));
  expect(api.createRecruitment).toHaveBeenCalledWith(expect.objectContaining({
    title: "6기 단원 모집", opensAt: "2027-03-02T09:00:00.000Z", closesAt: "2027-03-12T14:59:00.000Z",
    intro: "함께 노래할 단원을 모집합니다.", questions: ["지원 동기", "노래 경험"], published: true,
  }));
});

test("초안으로 저장하면 공개하지 않고, 빈 질문 칸은 빼고 보낸다", async () => {
  render(<RecruitmentForm />);
  change("제목", "6기 단원 모집");
  change("접수 시작 (한국 시간)", "2027-03-02T18:00");
  change("접수 마감 (한국 시간)", "2027-03-12T23:59");
  fireEvent.click(screen.getByRole("button", { name: "질문 더하기" }));
  change("질문 1", "지원 동기");
  fireEvent.click(screen.getByRole("button", { name: "질문 더하기" }));
  fireEvent.click(screen.getByRole("button", { name: "초안으로 저장" }));
  await waitFor(() => expect(api.createRecruitment).toHaveBeenCalledOnce());
  expect(api.createRecruitment).toHaveBeenCalledWith(expect.objectContaining({ questions: ["지원 동기"], published: false }));
});

test("마감이 시작보다 앞서면 저장하지 않고 알린다", async () => {
  render(<RecruitmentForm />);
  change("제목", "6기 단원 모집");
  change("접수 시작 (한국 시간)", "2027-03-12T18:00");
  change("접수 마감 (한국 시간)", "2027-03-02T18:00");
  fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("접수 마감은 시작보다 뒤여야 합니다.");
  expect(api.createRecruitment).not.toHaveBeenCalled();
});

test("고칠 때는 저장된 값이 채워져 있고, 질문 하나를 지워 저장하면 지원서 화면으로 돌아간다", async () => {
  render(<RecruitmentForm recruitment={saved()} />);
  expect(screen.getByLabelText("제목")).toHaveValue("6기 단원 모집");
  expect(screen.getByLabelText("접수 시작 (한국 시간)")).toHaveValue("2027-03-02T18:00");
  expect(screen.getByLabelText("질문 2")).toHaveValue("노래 경험");
  fireEvent.click(screen.getByRole("button", { name: "질문 2 지우기" }));
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/recruitments/3?done=saved"]));
  expect(api.updateRecruitment).toHaveBeenCalledWith(3, expect.objectContaining({ questions: ["지원 동기"], published: true }));
});

test("지원서가 들어온 모집은 질문을 바꿀 수 없고 삭제도 없다", () => {
  render(<RecruitmentForm recruitment={saved({ locked: true, applicationCount: 2 })} />);
  expect(screen.getByLabelText("질문 1")).toBeDisabled();
  expect(screen.getByText("지원서가 들어온 뒤에는 질문을 바꿀 수 없습니다.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "질문 더하기" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "삭제" })).not.toBeInTheDocument();
});

test("게시한 모집은 초안으로 내릴 수 있고, 지원서가 없으면 되물은 뒤 삭제한다", async () => {
  render(<RecruitmentForm recruitment={saved()} />);
  fireEvent.click(screen.getByRole("button", { name: "초안으로 내리기" }));
  await waitFor(() => expect(api.updateRecruitment).toHaveBeenCalledWith(3, expect.objectContaining({ published: false })));
  cleanup();
  nav.reset();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<RecruitmentForm recruitment={saved()} />);
  fireEvent.click(screen.getByRole("button", { name: "삭제" }));
  expect(api.deleteRecruitment).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "삭제" }));
  await waitFor(() => expect(nav.pushed).toEqual(["/admin/recruitments?done=deleted"]));
  expect(api.deleteRecruitment).toHaveBeenCalledWith(3);
});
