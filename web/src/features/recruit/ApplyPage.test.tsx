import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiRequestError } from "../../lib/api";
import { SLOW_MESSAGE } from "../auth/WaitingScore";
import { ApplyPage } from "./ApplyPage";
import type { MyApplication, PublicRecruitment, RecruitMe, RecruitState } from "./recruit";

const api = vi.hoisted(() => ({
  getCurrentRecruitment: vi.fn(), getRecruitMe: vi.fn(), loginApplicant: vi.fn(), logoutApplicant: vi.fn(),
  submitApplication: vi.fn(), withdrawApplication: vi.fn(),
}));
vi.mock("./recruit", async (original) => ({ ...await original<typeof import("./recruit")>(), ...api }));
// 구글 버튼은 구글 스크립트를 받아야 그려지므로, 누르면 확인값을 넘기는 버튼으로 바꿔 둡니다.
vi.mock("../auth/GoogleButton", () => ({
  GoogleButton: ({ onCredential }: { onCredential: (credential: string) => Promise<void> }) =>
    <button type="button" onClick={() => { void onCredential("google-credential"); }}>구글로 로그인</button>,
}));

const recruitment = (state: RecruitState): PublicRecruitment => ({
  id: 3, title: "6기 단원 모집", opensAt: "2027-03-02T09:00:00Z", closesAt: "2027-03-12T14:59:00Z", state,
  intro: "함께 노래할 6기 단원을 모집합니다.\n문의는 https://www.instagram.com/cnuc.hoir/ 로 주세요.",
});
const application = (patch: Partial<MyApplication> = {}): MyApplication => ({
  name: "한별", phone: "010-1234-5678", answers: ["노래가 좋아서", "없음"], submittedAt: "2027-03-03T01:00:00Z",
  updatedAt: "2027-03-03T01:00:00Z", status: "SUBMITTED", notice: "", ...patch,
});
const me = (state: RecruitState, mine: MyApplication | null = null): RecruitMe => ({
  email: "hanbyeol@gmail.com", name: "한별",
  recruitment: { ...recruitment(state), privacyNotice: "수집 항목: 이름, 연락처", questions: ["지원 동기", "노래 경험"] },
  application: mine,
});
function show(state: RecruitState | null, account: RecruitMe | null = null) {
  api.getCurrentRecruitment.mockResolvedValue(state && recruitment(state));
  api.getRecruitMe.mockResolvedValue(account);
  render(<ApplyPage />);
}

beforeEach(() => { Object.values(api).forEach((mock) => mock.mockReset()); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

test("게시된 모집이 없으면 모집 기간이 아니라고 알린다", async () => {
  show(null);
  expect(await screen.findByText("지금은 모집 기간이 아닙니다.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "구글로 로그인" })).not.toBeInTheDocument();
});

test("예정인 모집은 제목, 기간, 안내문과 시작 시각을 보여 주고 아직 로그인을 받지 않는다", async () => {
  show("UPCOMING");
  expect(await screen.findByRole("heading", { name: "6기 단원 모집" })).toBeInTheDocument();
  expect(screen.getByText("예정")).toBeInTheDocument();
  // Node의 ICU는 "PM 6:00", 브라우저는 "오후 6:00"로 그리므로 오전과 오후 표기는 고정하지 않습니다.
  expect(screen.getByText(/^2027\. 3\. 2\. \S+ 6:00 ~ 2027\. 3\. 12\. \S+ 11:59$/)).toBeInTheDocument();
  expect(screen.getByText(/함께 노래할 6기 단원을 모집합니다/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "https://www.instagram.com/cnuc.hoir/" })).toBeInTheDocument();
  expect(screen.getByText(/^접수는 2027\. 3\. 2\. \S+ 6:00에 시작합니다\.$/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "구글로 로그인" })).not.toBeInTheDocument();
});

test("접수 중에 구글로 로그인하면 지원서 폼이 열린다", async () => {
  show("OPEN");
  api.loginApplicant.mockResolvedValue({ email: "hanbyeol@gmail.com", name: "한별" });
  fireEvent.click(await screen.findByRole("button", { name: "구글로 로그인" }));
  api.getRecruitMe.mockResolvedValue(me("OPEN"));
  expect(await screen.findByLabelText("지원 동기")).toBeInTheDocument();
  expect(api.loginApplicant).toHaveBeenCalledWith("google-credential");
  expect(screen.getByText("hanbyeol@gmail.com")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "구글로 로그인" })).not.toBeInTheDocument();
});

test("모든 칸을 채우고 동의해야 지원서를 낼 수 있고, 내면 접수 완료로 바뀐다", async () => {
  show("OPEN", me("OPEN"));
  expect(await screen.findByLabelText("이름")).toHaveValue("한별");
  const submit = screen.getByRole("button", { name: "지원서 내기" });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText("연락처"), { target: { value: " 010-1234-5678 " } });
  fireEvent.change(screen.getByLabelText("지원 동기"), { target: { value: "노래가 좋아서" } });
  fireEvent.change(screen.getByLabelText("노래 경험"), { target: { value: "없음" } });
  expect(submit).toBeDisabled();
  expect(screen.getByText("수집 항목: 이름, 연락처")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("개인정보 수집과 이용에 동의합니다."));
  expect(submit).toBeEnabled();

  api.submitApplication.mockResolvedValue(application());
  fireEvent.click(submit);
  expect(await screen.findByText("지원서를 냈습니다. 마감 전까지 고치거나 취소할 수 있습니다.")).toBeInTheDocument();
  // 폼이 보여 준 모집의 번호와 질문을 함께 보냅니다. 그사이 모집이나 질문이 바뀌었으면 서버가 받지 않습니다.
  expect(api.submitApplication).toHaveBeenCalledWith(3, { name: "한별", phone: "010-1234-5678", questions: ["지원 동기", "노래 경험"],
    answers: ["노래가 좋아서", "없음"], consent: true });
  expect(screen.getByText("접수 완료")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "지원서 내기" })).not.toBeInTheDocument();
});

test("낸 지원서는 내용을 보여 주고, 고치면 그 내용으로 다시 저장한다", async () => {
  show("OPEN", me("OPEN", application()));
  const answers = within(await screen.findByRole("region", { name: "내 지원서" }));
  expect(answers.getByText("지원 동기")).toBeInTheDocument();
  expect(answers.getByText("노래가 좋아서")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "지원서 고치기" }));
  expect(screen.getByLabelText("지원 동기")).toHaveValue("노래가 좋아서");
  expect(screen.getByLabelText("연락처")).toHaveValue("010-1234-5678");
  fireEvent.change(screen.getByLabelText("지원 동기"), { target: { value: "무대에 서고 싶어서" } });
  fireEvent.click(screen.getByLabelText("개인정보 수집과 이용에 동의합니다."));
  api.submitApplication.mockResolvedValue(application({ answers: ["무대에 서고 싶어서", "없음"] }));
  fireEvent.click(screen.getByRole("button", { name: "고친 내용 저장" }));
  // 저장이 끝나면 폼이 닫히고 내 지원서가 다시 보입니다. 폼의 입력 칸이 아니라 그 안에서 찾습니다.
  await waitFor(() => expect(screen.queryByRole("button", { name: "고친 내용 저장" })).not.toBeInTheDocument());
  expect(within(screen.getByRole("region", { name: "내 지원서" })).getByText("무대에 서고 싶어서")).toBeInTheDocument();
  expect(api.submitApplication).toHaveBeenCalledWith(3, expect.objectContaining({ answers: ["무대에 서고 싶어서", "없음"] }));
});

test("지원 취소는 한 번 되묻고, 취소하면 빈 지원서 폼으로 돌아간다", async () => {
  show("OPEN", me("OPEN", application()));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(await screen.findByRole("button", { name: "지원 취소" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(api.withdrawApplication).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  api.withdrawApplication.mockResolvedValue(undefined);
  fireEvent.click(screen.getByRole("button", { name: "지원 취소" }));
  expect(await screen.findByRole("button", { name: "지원서 내기" })).toBeInTheDocument();
  expect(screen.getByLabelText("지원 동기")).toHaveValue("");
  // 화면이 보여 준 모집의 지원서만 취소합니다.
  expect(api.withdrawApplication).toHaveBeenCalledWith(3);
});

// 로그아웃은 됐는데 그 뒤 내 지원 정보를 다시 받지 못했다고, 앞 사람의 계정과 지원서를 그대로 보여 주면 안 됩니다.
test("로그아웃이 되면 내 정보를 다시 받지 못해도 로그인 전 화면으로 돌아간다", async () => {
  show("OPEN", me("OPEN", application()));
  await screen.findByRole("region", { name: "내 지원서" });
  api.logoutApplicant.mockResolvedValue(undefined);
  api.getRecruitMe.mockRejectedValue(new Error("끊김"));
  fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
  expect(await screen.findByRole("button", { name: "구글로 로그인" })).toBeInTheDocument();
  expect(screen.queryByText("hanbyeol@gmail.com")).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "내 지원서" })).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("로그아웃하지 못하면 알리고 로그인한 계정을 그대로 둔다", async () => {
  show("OPEN", me("OPEN", application()));
  await screen.findByRole("region", { name: "내 지원서" });
  api.logoutApplicant.mockRejectedValue(new Error("끊김"));
  fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("로그아웃하지 못했습니다.");
  expect(screen.getByText("hanbyeol@gmail.com")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "내 지원서" })).toBeInTheDocument();
});

test("마감 뒤 로그인 전에는 마감을 알리고 결과를 보려면 로그인하라고 한다", async () => {
  show("CLOSED");
  expect(await screen.findByText("접수가 마감되었습니다. 지원한 구글 계정으로 로그인하면 결과를 볼 수 있습니다.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "구글로 로그인" })).toBeInTheDocument();
});

test("발표된 결과와 그 안내문을 보여 주고, 마감 뒤에는 고칠 수 없다", async () => {
  show("CLOSED", me("CLOSED", application({ status: "FIRST_PASSED", notice: "면접은 3월 15일 오후 6시입니다." })));
  expect(await screen.findByText("1차 합격")).toBeInTheDocument();
  expect(screen.getByText("면접은 3월 15일 오후 6시입니다.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "지원서 고치기" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "지원 취소" })).not.toBeInTheDocument();
});

test("결과 발표 전에는 접수 완료와 함께 기다리라고 알린다", async () => {
  show("CLOSED", me("CLOSED", application()));
  expect(await screen.findByText("접수 완료")).toBeInTheDocument();
  expect(screen.getByText("결과는 발표되면 이 페이지에서 볼 수 있습니다.")).toBeInTheDocument();
});

test("마감 뒤 이 계정으로 낸 지원서가 없으면 다른 계정을 안내하고, 로그아웃하면 로그인으로 돌아간다", async () => {
  show("CLOSED", me("CLOSED"));
  expect(await screen.findByText(/이 계정으로 낸 지원서가 없습니다/)).toBeInTheDocument();
  api.logoutApplicant.mockResolvedValue(undefined);
  api.getRecruitMe.mockResolvedValue(null);
  fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
  expect(await screen.findByRole("button", { name: "구글로 로그인" })).toBeInTheDocument();
  expect(api.logoutApplicant).toHaveBeenCalledOnce();
});

test("서버가 거절한 이유를 그대로 알리고 폼을 유지한다", async () => {
  show("OPEN", me("OPEN"));
  fireEvent.change(await screen.findByLabelText("연락처"), { target: { value: "010-1234-5678" } });
  fireEvent.change(screen.getByLabelText("지원 동기"), { target: { value: "동기" } });
  fireEvent.change(screen.getByLabelText("노래 경험"), { target: { value: "경험" } });
  fireEvent.click(screen.getByLabelText("개인정보 수집과 이용에 동의합니다."));
  api.submitApplication.mockRejectedValue(new ApiRequestError(409, "RECRUITMENT_NOT_OPEN", "지금은 지원서를 받는 기간이 아닙니다."));
  fireEvent.click(screen.getByRole("button", { name: "지원서 내기" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("지금은 지원서를 받는 기간이 아닙니다.");
  expect(screen.getByLabelText("지원 동기")).toHaveValue("동기");
});

test("불러오지 못하면 알리고, 다시 시도하면 보여 준다", async () => {
  api.getCurrentRecruitment.mockRejectedValueOnce(new Error("실패")).mockResolvedValue(recruitment("UPCOMING"));
  api.getRecruitMe.mockResolvedValue(null);
  render(<ApplyPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("모집 안내를 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "6기 단원 모집" })).toBeInTheDocument());
});

test("접수 중이어도 결과가 발표된 지원서에는 고치기와 취소가 없다", async () => {
  show("OPEN", me("OPEN", application({ status: "REJECTED", notice: "지원해 주셔서 감사합니다." })));
  const mine = within(await screen.findByRole("region", { name: "내 지원서" }));
  expect(mine.getByText("불합격")).toBeInTheDocument();
  expect(mine.getByText("지원해 주셔서 감사합니다.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "지원서 고치기" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "지원 취소" })).not.toBeInTheDocument();
});

test("3초 넘게 걸리면 서버를 깨우는 중이라고 같은 알림 영역으로 알린다", () => {
  vi.useFakeTimers();
  api.getCurrentRecruitment.mockReturnValue(new Promise(() => {}));
  api.getRecruitMe.mockReturnValue(new Promise(() => {}));
  render(<ApplyPage />);
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("모집 안내를 불러오는 중입니다.");
  act(() => { vi.advanceTimersByTime(3000); });
  expect(screen.getByRole("status")).toBe(status);
  expect(status).toHaveTextContent(SLOW_MESSAGE);
  expect(screen.getByText(SLOW_MESSAGE, { selector: "p" })).toBeInTheDocument();
});
