import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiRequestError } from "../../lib/api";
import { RecruitmentEdit } from "./RecruitmentEdit";

vi.mock("next/navigation", () => import("../../test/navigation"));
const getAdminRecruitment = vi.fn();
vi.mock("./recruit", async (original) => ({ ...await original<typeof import("./recruit")>(), getAdminRecruitment: (id: number) => getAdminRecruitment(id) }));

beforeEach(() => { getAdminRecruitment.mockReset(); });
afterEach(cleanup);

test("모집을 받아 고치는 폼에 채운다", async () => {
  getAdminRecruitment.mockResolvedValue({
    id: 3, title: "6기 단원 모집", opensAt: "2027-03-02T09:00:00Z", closesAt: "2027-03-12T14:59:00Z", intro: "", privacyNotice: "안내",
    questions: ["지원 동기"], firstPassNotice: "", acceptNotice: "", rejectNotice: "", published: false, state: "UPCOMING",
    applicationCount: 0, locked: false, resultsPublishedAt: null,
  });
  render(<RecruitmentEdit recruitmentId={3} />);
  expect(await screen.findByLabelText("제목")).toHaveValue("6기 단원 모집");
  expect(screen.getByRole("heading", { level: 1, name: "모집 고치기" })).toBeInTheDocument();
  expect(getAdminRecruitment).toHaveBeenCalledWith(3);
});

test("없는 모집이면 찾을 수 없다고 알린다", async () => {
  getAdminRecruitment.mockRejectedValue(new ApiRequestError(404, "RECRUITMENT_NOT_FOUND", "모집을 찾을 수 없습니다."));
  render(<RecruitmentEdit recruitmentId={3} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("모집을 찾을 수 없습니다.");
  expect(screen.getByRole("link", { name: "모집 관리로" })).toHaveAttribute("href", "/admin/recruitments");
});
