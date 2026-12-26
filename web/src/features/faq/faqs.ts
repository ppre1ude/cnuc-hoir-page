import { apiRequest } from "../../lib/api";

export type Faq = { id: number; question: string; answer: string };
export type AdminFaq = Faq & { published: boolean; updatedAt: string; updatedBy: string };
export type FaqInput = { question: string; answer: string; published: boolean };

// 공개 화면은 단원용 apiRequest를 쓰지 않습니다. 그 함수는 401을 받으면 단원 로그인 화면으로 보냅니다.
// 머리글의 FAQ 링크와 질문 목록이 같이 묻기 때문에 1분 동안은 한 번 받은 응답을 같이 씁니다.
const REMEMBER_MS = 60_000;
let remembered: { at: number; promise: Promise<Faq[]> } | null = null;

export function forgetPublicFaqs(): void { remembered = null; }

export function getPublicFaqs(): Promise<Faq[]> {
  if (remembered && Date.now() - remembered.at < REMEMBER_MS) return remembered.promise;
  const request = (): Promise<Faq[]> => fetch("/api/v1/public/faqs", { cache: "no-store" }).then((response) => {
    if (!response.ok) throw new Error("자주 묻는 질문을 받지 못했습니다.");
    return response.json() as Promise<Faq[]>;
  });
  // 잠든 서버가 깨어나는 사이 첫 요청이 중계에서 끊기는 일이 있어, 받지 못하면 곧바로 한 번 더 받습니다.
  const promise = request().catch(() => request());
  remembered = { at: Date.now(), promise };
  promise.catch(() => { if (remembered?.promise === promise) remembered = null; });
  return promise;
}

export function getAdminFaqs(): Promise<AdminFaq[]> { return apiRequest("/admin/faqs", { cache: "no-store" }); }
export function getAdminFaq(id: number): Promise<AdminFaq> { return apiRequest(`/admin/faqs/${id}`, { cache: "no-store" }); }

// 운영진이 바꾼 내용이 같은 탭의 공개 머리글에도 바로 보이게, 쓰기 뒤에는 기억한 공개 목록을 버립니다.
function write<T>(path: string, method: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).finally(forgetPublicFaqs);
}
export function createFaq(input: FaqInput): Promise<AdminFaq> { return write("/admin/faqs", "POST", input); }
export function updateFaq(id: number, input: FaqInput): Promise<AdminFaq> { return write(`/admin/faqs/${id}`, "PUT", input); }
export function deleteFaq(id: number): Promise<void> { return write(`/admin/faqs/${id}`, "DELETE"); }
export function reorderFaqs(ids: number[]): Promise<void> { return write("/admin/faqs/order", "PUT", { ids }); }
