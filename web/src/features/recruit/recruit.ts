import { ApiRequestError, apiRequest } from "../../lib/api";

export type RecruitState = "UPCOMING" | "OPEN" | "CLOSED";
export type ApplicationStatus = "SUBMITTED" | "FIRST_PASSED" | "ACCEPTED" | "REJECTED";
// 로그인 전에도 보이는 모집 안내입니다. 질문과 결과 안내문은 지원자로 로그인해야 받습니다.
export type PublicRecruitment = { id: number; title: string; opensAt: string; closesAt: string; state: RecruitState; intro: string };
export type ApplicantRecruitment = PublicRecruitment & { privacyNotice: string; questions: string[] };
// status는 운영진이 발표한 상태이고, notice는 그 상태에 맞는 안내문입니다.
export type MyApplication = {
  name: string; phone: string; answers: string[]; submittedAt: string; updatedAt: string; status: ApplicationStatus; notice: string;
};
export type RecruitMe = { email: string; name: string; recruitment: ApplicantRecruitment | null; application: MyApplication | null };
// questions는 폼이 보여 준 질문입니다. 답과 같은 순서이고, 서버는 지금의 질문과 다르면 받지 않습니다.
export type ApplicationInput = { name: string; phone: string; questions: string[]; answers: string[]; consent: boolean };

export const applicationStatusLabel: Record<ApplicationStatus, string> = {
  SUBMITTED: "접수 완료", FIRST_PASSED: "1차 합격", ACCEPTED: "최종 합격", REJECTED: "불합격",
};
export const applicationStatuses = Object.keys(applicationStatusLabel) as ApplicationStatus[];
export const recruitStateLabel: Record<RecruitState, string> = { UPCOMING: "예정", OPEN: "접수 중", CLOSED: "마감" };

const json = (method: string, body?: unknown): RequestInit =>
  ({ method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });

// 게시된 지금의 모집입니다. 없으면 null입니다.
// 잠든 서버가 깨어나는 사이 첫 요청이 중계에서 끊기는 일이 있어, 받지 못하면 곧바로 한 번 더 받습니다.
// 이 답으로 공개 화면의 지원 버튼이 갈 곳을 정하므로, 한 번 끊겼다고 구글 폼에 머물면 안 됩니다.
export function getCurrentRecruitment(): Promise<PublicRecruitment | null> {
  const request = () => apiRequest<{ recruitment: PublicRecruitment | null }>("/public/recruitment").then((response) => response.recruitment);
  return request().catch(() => request());
}

// 지원자로 로그인하지 않았으면 null입니다. 지원서 상태는 운영진이 바꾸므로 기억하지 않고 매번 받습니다.
export function getRecruitMe(): Promise<RecruitMe | null> {
  return apiRequest<RecruitMe>("/recruit/me", { cache: "no-store" }).catch((error: unknown) => {
    if (error instanceof ApiRequestError && error.status === 401) return null;
    throw error;
  });
}

export function loginApplicant(credential: string): Promise<{ email: string; name: string }> {
  return apiRequest("/recruit/session", json("POST", { credential }));
}
export function logoutApplicant(): Promise<void> { return apiRequest("/recruit/logout", json("POST")); }
// recruitmentId는 폼이 보여 준 모집입니다. 폼을 연 뒤 모집이 바뀌었으면 서버가 다른 모집에 쓰지 않고 거절합니다.
export function submitApplication(recruitmentId: number, input: ApplicationInput): Promise<MyApplication> {
  return apiRequest(`/recruit/${recruitmentId}/application`, json("PUT", input));
}
export function withdrawApplication(recruitmentId: number): Promise<void> { return apiRequest(`/recruit/${recruitmentId}/application`, json("DELETE")); }

// 운영진의 모집 관리입니다.
export type RecruitmentInput = {
  title: string; opensAt: string; closesAt: string; intro: string; privacyNotice: string; questions: string[];
  firstPassNotice: string; acceptNotice: string; rejectNotice: string; published: boolean;
};
// locked는 지원서가 들어와 질문을 바꿀 수 없다는 뜻입니다.
export type AdminRecruitment = RecruitmentInput & {
  id: number; state: RecruitState; applicationCount: number; locked: boolean; resultsPublishedAt: string | null;
};
// status는 운영진이 정해 둔 상태, publishedStatus는 지원자에게 보이는 상태입니다.
export type AdminApplication = {
  id: number; name: string; email: string; phone: string; answers: string[];
  status: ApplicationStatus; publishedStatus: ApplicationStatus; submittedAt: string; updatedAt: string;
};

export function getAdminRecruitments(): Promise<AdminRecruitment[]> { return apiRequest("/admin/recruitments", { cache: "no-store" }); }
export function getAdminRecruitment(id: number): Promise<AdminRecruitment> { return apiRequest(`/admin/recruitments/${id}`, { cache: "no-store" }); }
export function createRecruitment(input: RecruitmentInput): Promise<AdminRecruitment> { return apiRequest("/admin/recruitments", json("POST", input)); }
export function updateRecruitment(id: number, input: RecruitmentInput): Promise<AdminRecruitment> { return apiRequest(`/admin/recruitments/${id}`, json("PUT", input)); }
export function deleteRecruitment(id: number): Promise<void> { return apiRequest(`/admin/recruitments/${id}`, json("DELETE")); }
export function getRecruitApplications(id: number): Promise<AdminApplication[]> { return apiRequest(`/admin/recruitments/${id}/applications`, { cache: "no-store" }); }
export function decideApplication(id: number, applicationId: number, status: ApplicationStatus): Promise<void> {
  return apiRequest(`/admin/recruitments/${id}/applications/${applicationId}/status`, json("PUT", { status }));
}
// reviewed는 화면에서 본 지원서와 상태입니다. 서버가 지금 저장된 것과 견줘, 하나라도 다르면 발표하지 않습니다.
export function publishResults(id: number, reviewed: { id: number; status: ApplicationStatus }[]): Promise<void> {
  return apiRequest(`/admin/recruitments/${id}/results`, json("POST", { applications: reviewed }));
}
export function deleteApplication(id: number, applicationId: number): Promise<void> {
  return apiRequest(`/admin/recruitments/${id}/applications/${applicationId}`, json("DELETE"));
}
export function deleteApplications(id: number): Promise<void> { return apiRequest(`/admin/recruitments/${id}/applications`, json("DELETE")); }
