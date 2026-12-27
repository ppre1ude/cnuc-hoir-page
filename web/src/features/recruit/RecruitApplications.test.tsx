import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiRequestError } from "../../lib/api";
import { nav } from "../../test/navigation";
import { RecruitApplications } from "./RecruitApplications";
import type { AdminApplication, AdminRecruitment } from "./recruit";

vi.mock("next/navigation", () => import("../../test/navigation"));
const api = vi.hoisted(() => ({
  getAdminRecruitment: vi.fn(), getRecruitApplications: vi.fn(), decideApplication: vi.fn(), publishResults: vi.fn(),
  deleteApplication: vi.fn(), deleteApplications: vi.fn(),
}));
vi.mock("./recruit", async (original) => ({ ...await original<typeof import("./recruit")>(), ...api }));

const recruitment = (patch: Partial<AdminRecruitment> = {}): AdminRecruitment => ({
  id: 3, title: "6기 단원 모집", opensAt: "2027-03-02T09:00:00Z", closesAt: "2027-03-12T14:59:00Z", intro: "", privacyNotice: "안내",
  questions: ["지원 동기", "노래 경험"], firstPassNotice: "", acceptNotice: "", rejectNotice: "", published: true, state: "OPEN",
  applicationCount: 2, locked: true, resultsPublishedAt: null, ...patch,
});
const applicant = (id: number, name: string, patch: Partial<AdminApplication> = {}): AdminApplication => ({
  id, name, email: `${name}@gmail.com`, phone: "010-1234-5678", answers: [`${name}의 동기`, `${name}의 경험`], status: "SUBMITTED",
  publishedStatus: "SUBMITTED", submittedAt: "2027-03-03T01:00:00Z", updatedAt: "2027-03-03T01:00:00Z", ...patch,
});
function show(item: AdminRecruitment, applications: AdminApplication[]) {
  api.getAdminRecruitment.mockResolvedValue(item);
  api.getRecruitApplications.mockResolvedValue(applications);
  render(<RecruitApplications recruitmentId={3} />);
}
const row = (name: string) => within(screen.getByRole("list", { name: "지원자 목록" })).getByRole("button", { name: new RegExp(name) });
const detail = () => within(screen.getByRole("region", { name: "고른 지원서" }));

beforeEach(() => {
  nav.reset(); nav.pathname = "/admin/recruitments/3";
  Object.values(api).forEach((mock) => mock.mockReset());
  api.decideApplication.mockResolvedValue(undefined); api.publishResults.mockResolvedValue(undefined);
  api.deleteApplication.mockResolvedValue(undefined); api.deleteApplications.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("모집 제목과 지원자 목록을 보이고, 첫 지원자의 연락처와 답을 질문 아래에 보여 준다", async () => {
  show(recruitment(), [applicant(11, "한별"), applicant(12, "은솔")]);
  expect(await screen.findByRole("heading", { level: 1, name: "6기 단원 모집" })).toBeInTheDocument();
  expect(row("한별")).toHaveAttribute("aria-current", "true");
  expect(detail().getByText("한별@gmail.com")).toBeInTheDocument();
  expect(detail().getByText("010-1234-5678")).toBeInTheDocument();
  expect(detail().getByText("지원 동기")).toBeInTheDocument();
  expect(detail().getByText("한별의 동기")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "모집 고치기" })).toHaveAttribute("href", "/admin/recruitments/3/edit");

  fireEvent.click(row("은솔"));
  expect(detail().getByText("은솔의 경험")).toBeInTheDocument();
  expect(detail().queryByText("한별의 동기")).not.toBeInTheDocument();
});

test("상태를 정하면 발표 전으로 표시되고, 결과 발표를 눌러야 지원자에게 보인다", async () => {
  show(recruitment(), [applicant(11, "한별"), applicant(12, "은솔")]);
  const publish = await screen.findByRole("button", { name: "결과 발표" });
  expect(publish).toBeDisabled();
  fireEvent.click(detail().getByRole("button", { name: "1차 합격" }));
  await waitFor(() => expect(api.decideApplication).toHaveBeenCalledWith(3, 11, "FIRST_PASSED"));
  await waitFor(() => expect(row("한별")).toHaveTextContent("1차 합격"));
  expect(row("한별")).toHaveTextContent("발표 전");
  expect(detail().getByRole("button", { name: "1차 합격" })).toHaveAttribute("aria-pressed", "true");
  expect(publish).toBeEnabled();

  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(publish);
  expect(api.publishResults).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  api.getRecruitApplications.mockResolvedValue([applicant(11, "한별", { status: "FIRST_PASSED", publishedStatus: "FIRST_PASSED" }), applicant(12, "은솔")]);
  fireEvent.click(publish);
  expect(await screen.findByText("결과를 발표했습니다.")).toBeInTheDocument();
  // 화면에서 본 지원서와 상태를 함께 보냅니다.
  expect(api.publishResults).toHaveBeenCalledWith(3, [{ id: 11, status: "FIRST_PASSED" }, { id: 12, status: "SUBMITTED" }]);
  await waitFor(() => expect(row("한별")).not.toHaveTextContent("발표 전"));
});

// 발표는 서버에 정해져 있는 상태를 모두 공개합니다. 내 화면이 낡았으면 내가 보지 못한 상태까지 나가므로,
// 화면에서 본 상태를 함께 보내고 서버가 지금 저장된 것과 다르면 발표하지 않습니다.
test("그사이 다른 운영진이 상태를 바꿨으면 서버가 발표를 거절하고, 바뀐 목록을 다시 보여 준다", async () => {
  show(recruitment(), [applicant(11, "한별", { status: "FIRST_PASSED" }), applicant(12, "은솔")]);
  const publish = await screen.findByRole("button", { name: "결과 발표" });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.publishResults.mockRejectedValueOnce(new ApiRequestError(409, "APPLICATIONS_CHANGED", "그사이 지원서나 상태가 바뀌었습니다. 목록을 다시 확인한 뒤 발표해 주세요."));
  api.getRecruitApplications.mockResolvedValue([applicant(11, "한별", { status: "FIRST_PASSED" }), applicant(12, "은솔", { status: "REJECTED" })]);
  fireEvent.click(publish);
  expect(await screen.findByRole("alert")).toHaveTextContent("그사이 지원서나 상태가 바뀌었습니다. 목록을 다시 확인한 뒤 발표해 주세요.");
  // 내가 본 것은 은솔이 접수 완료인 화면입니다.
  expect(api.publishResults).toHaveBeenCalledWith(3, [{ id: 11, status: "FIRST_PASSED" }, { id: 12, status: "SUBMITTED" }]);
  await waitFor(() => expect(row("은솔")).toHaveTextContent("불합격"));
  expect(row("은솔")).toHaveTextContent("발표 전");
  expect(screen.queryByText("결과를 발표했습니다.")).not.toBeInTheDocument();

  // 바뀐 목록을 본 뒤 다시 누르면 그 목록의 상태로 발표합니다.
  fireEvent.click(screen.getByRole("button", { name: "결과 발표" }));
  expect(await screen.findByText("결과를 발표했습니다.")).toBeInTheDocument();
  expect(api.publishResults).toHaveBeenLastCalledWith(3, [{ id: 11, status: "FIRST_PASSED" }, { id: 12, status: "REJECTED" }]);
});

test("지원서 하나는 되물은 뒤 지우고 목록을 다시 받는다", async () => {
  show(recruitment(), [applicant(11, "한별"), applicant(12, "은솔")]);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  await screen.findByRole("region", { name: "고른 지원서" });
  // 처음 목록은 이미 받았습니다. 지운 뒤 다시 받을 때는 한 사람만 남아 있습니다.
  api.getRecruitApplications.mockResolvedValue([applicant(12, "은솔")]);
  fireEvent.click(detail().getByRole("button", { name: "지원서 삭제" }));
  await waitFor(() => expect(api.deleteApplication).toHaveBeenCalledWith(3, 11));
  expect(confirm).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole("button", { name: /한별/ })).not.toBeInTheDocument());
});

test("마감한 모집에서만 지원서를 모두 지울 수 있다", async () => {
  show(recruitment(), [applicant(11, "한별")]);
  await screen.findByRole("list", { name: "지원자 목록" });
  expect(screen.queryByRole("button", { name: "지원서 모두 삭제" })).not.toBeInTheDocument();
  cleanup();
  show(recruitment({ state: "CLOSED" }), [applicant(11, "한별")]);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const removeAll = await screen.findByRole("button", { name: "지원서 모두 삭제" });
  api.getRecruitApplications.mockResolvedValue([]);
  fireEvent.click(removeAll);
  await waitFor(() => expect(api.deleteApplications).toHaveBeenCalledWith(3));
  expect(await screen.findByText("아직 들어온 지원서가 없습니다.")).toBeInTheDocument();
});

test("지원서가 없으면 없다고 알리고 결과 발표는 꺼 둔다", async () => {
  show(recruitment({ applicationCount: 0, locked: false }), []);
  expect(await screen.findByText("아직 들어온 지원서가 없습니다.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "결과 발표" })).toBeDisabled();
});

test("없는 모집이면 찾을 수 없다고 알린다", async () => {
  api.getAdminRecruitment.mockRejectedValue(new ApiRequestError(404, "RECRUITMENT_NOT_FOUND", "모집을 찾을 수 없습니다."));
  api.getRecruitApplications.mockRejectedValue(new ApiRequestError(404, "RECRUITMENT_NOT_FOUND", "모집을 찾을 수 없습니다."));
  render(<RecruitApplications recruitmentId={3} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("모집을 찾을 수 없습니다.");
  expect(screen.getByRole("link", { name: "모집 관리로" })).toHaveAttribute("href", "/admin/recruitments");
});

test("모집을 고치고 돌아오면 저장했다고 한 번 알린다", async () => {
  nav.search = "done=saved";
  show(recruitment(), []);
  expect(await screen.findByText("모집을 저장했습니다.")).toBeInTheDocument();
  await waitFor(() => expect(nav.replaced).toContain("/admin/recruitments/3"));
});
