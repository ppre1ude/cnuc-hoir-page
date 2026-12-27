import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forgetPublicFaqs, getPublicFaqs } from "./faqs";

const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); forgetPublicFaqs(); });
afterEach(() => { vi.unstubAllGlobals(); });

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

test("공개 질문은 로그인 없이 공개 주소에서 받는다", async () => {
  fetchMock.mockResolvedValue(ok([{ id: 1, question: "질문", answer: "답" }]));
  await expect(getPublicFaqs()).resolves.toEqual([{ id: 1, question: "질문", answer: "답" }]);
  expect(fetchMock).toHaveBeenCalledWith("/api/v1/public/faqs", { cache: "no-store" });
});

test("머리글과 목록이 같이 물어도 요청은 한 번만 나간다", async () => {
  fetchMock.mockResolvedValue(ok([]));
  await Promise.all([getPublicFaqs(), getPublicFaqs()]);
  await getPublicFaqs();
  expect(fetchMock).toHaveBeenCalledOnce();
});

// 잠든 서버가 깨어나는 사이 첫 요청이 끊기는 일이 있어, 받지 못하면 곧바로 한 번 더 받습니다.
test("받지 못하면 곧바로 한 번 더 받는다", async () => {
  fetchMock.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({}) }).mockResolvedValueOnce(ok([{ id: 1, question: "질문", answer: "답" }]));
  await expect(getPublicFaqs()).resolves.toHaveLength(1);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("두 번 다 받지 못하면 실패로 알리고, 다음에는 다시 받는다", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({}) })
    .mockResolvedValueOnce(ok([]));
  await expect(getPublicFaqs()).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await expect(getPublicFaqs()).resolves.toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
