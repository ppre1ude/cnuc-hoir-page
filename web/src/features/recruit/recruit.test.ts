import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiRequestError } from "../../lib/api";

const apiRequest = vi.fn();
vi.mock("../../lib/api", async (original) => ({ ...await original<typeof import("../../lib/api")>(), apiRequest: (...args: unknown[]) => apiRequest(...args) }));

import { applicationStatusLabel, getCurrentRecruitment, getRecruitMe, recruitStateLabel } from "./recruit";

beforeEach(() => { apiRequest.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); });

test("지금의 모집이 없으면 null이다", async () => {
  apiRequest.mockResolvedValueOnce({ recruitment: null });
  await expect(getCurrentRecruitment()).resolves.toBeNull();
  expect(apiRequest).toHaveBeenCalledWith("/public/recruitment");
});

test("지원자로 로그인하지 않았으면 내 지원 정보는 null이고, 다른 오류는 그대로 알린다", async () => {
  apiRequest.mockRejectedValueOnce(new ApiRequestError(401, "RECRUIT_LOGIN_REQUIRED", "구글 계정으로 로그인해 주세요."));
  await expect(getRecruitMe()).resolves.toBeNull();
  apiRequest.mockRejectedValueOnce(new ApiRequestError(500, "REQUEST_FAILED", "실패"));
  await expect(getRecruitMe()).rejects.toMatchObject({ status: 500 });
});

test("상태 이름은 용어 사전의 말을 쓴다", () => {
  expect(applicationStatusLabel).toEqual({ SUBMITTED: "접수 완료", FIRST_PASSED: "1차 합격", ACCEPTED: "최종 합격", REJECTED: "불합격" });
  expect(recruitStateLabel).toEqual({ UPCOMING: "예정", OPEN: "접수 중", CLOSED: "마감" });
});

test("지금의 모집을 받지 못하면 곧바로 한 번 더 받고, 그래도 안 되면 실패로 알린다", async () => {
  apiRequest.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ recruitment: null });
  await expect(getCurrentRecruitment()).resolves.toBeNull();
  expect(apiRequest).toHaveBeenCalledTimes(2);

  apiRequest.mockReset();
  apiRequest.mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(getCurrentRecruitment()).rejects.toThrow();
  expect(apiRequest).toHaveBeenCalledTimes(2);
});
