import { afterEach, expect, test, vi } from "vitest";
import { ApiRequestError, apiRequest, clearRequestCache, forgetCsrfToken, onPermissionDenied, onWriteCompleted } from "./api";

afterEach(() => { vi.unstubAllGlobals(); clearRequestCache(); forgetCsrfToken(); });

test.each(["/auth/account-setup/confirm", "/admin/members/1/account-setup"])(
  "%s의 본문 없는 204 응답을 성공으로 처리합니다",
  async (path) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ token: "csrf" }) })
      .mockResolvedValueOnce({ ok: true, status: 204, json: async () => { throw new Error("본문 없음"); } });
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiRequest<void>(path, { method: "POST" })).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  },
);

test("출석 대상 아님 403은 승인 대기 화면으로 이동하지 않습니다", async () => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { origin: "https://choir.example", replace } });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: false, status: 403, json: async () => ({ code: "NOT_ELIGIBLE", message: "출석 대상 아님" }),
  }));
  await expect(apiRequest("/events/3/attendance/me")).rejects.toMatchObject({ code: "NOT_ELIGIBLE" });
  expect(replace).not.toHaveBeenCalled();
});

function respond(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status, json: async () => body }));
}

test("회원 요청이 401이면 로그인으로 이동합니다", async () => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { origin: "https://choir.example", pathname: "/notices", search: "?notice=5", hash: "", replace } });
  respond(401, { code: "UNAUTHENTICATED", message: "로그인이 필요합니다." });
  await expect(apiRequest("/notices")).rejects.toMatchObject({ status: 401 });
  expect(replace).toHaveBeenCalledWith(new URL("/login#next=%2Fnotices%3Fnotice%3D5", "https://choir.example"));
});

test("세션 확인 요청의 401은 transport가 이동시키지 않습니다", async () => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { origin: "https://choir.example", replace } });
  respond(401, { code: "UNAUTHENTICATED", message: "로그인이 필요합니다." });
  await expect(apiRequest("/auth/me")).rejects.toMatchObject({ status: 401 });
  expect(replace).not.toHaveBeenCalled();
});

test("승인 필요 403이면 가입 상태 화면으로 이동합니다", async () => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { origin: "https://choir.example", replace } });
  respond(403, { code: "APPROVAL_REQUIRED", message: "승인 필요" });
  await expect(apiRequest("/notices")).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
  expect(replace).toHaveBeenCalledWith(new URL("/application-status", "https://choir.example"));
});

test("권한 부족 403은 이동하지 않고 등록된 함수에 알립니다", async () => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { origin: "https://choir.example", replace } });
  const listener = vi.fn();
  const unsubscribe = onPermissionDenied(listener);
  respond(403, { code: "PERMISSION_REQUIRED", message: "권한 없음" });
  await expect(apiRequest("/admin/notices")).rejects.toMatchObject({ code: "PERMISSION_REQUIRED" });
  expect(listener).toHaveBeenCalledTimes(1);
  expect(replace).not.toHaveBeenCalled();
  unsubscribe();
  await expect(apiRequest("/admin/notices")).rejects.toMatchObject({ code: "PERMISSION_REQUIRED" });
  expect(listener).toHaveBeenCalledTimes(1);
});

// 화면을 켜 둔 사이 OB가 된 단원은 회비와 비품 요청에서 이 403을 받습니다. 세션을 다시 받아야 화면이 "활동 단원만" 안내로 바뀝니다.
test("활동 단원만 쓰는 기능의 403도 이동하지 않고 등록된 함수에 알립니다", async () => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { origin: "https://choir.example", replace } });
  const listener = vi.fn();
  const unsubscribe = onPermissionDenied(listener);
  respond(403, { code: "ACTIVE_MEMBER_REQUIRED", message: "활동 단원만 이용할 수 있습니다." });
  await expect(apiRequest("/ledger")).rejects.toMatchObject({ code: "ACTIVE_MEMBER_REQUIRED" });
  expect(listener).toHaveBeenCalledTimes(1);
  expect(replace).not.toHaveBeenCalled();
  unsubscribe();
});

test("쓰기 요청이 끝나면 구독자에게 알리고, 인증 쓰기는 알리지 않습니다", async () => {
  const responses = [
    { ok: true, status: 204 },
    { ok: false, status: 500, json: async () => ({ code: "REQUEST_FAILED", message: "오류" }) },
    { ok: true, status: 204 },
    { ok: true, status: 204 },
  ];
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) =>
    url.includes("/auth/csrf") ? { ok: true, json: async () => ({ token: "csrf" }) } : responses.shift()));
  const listener = vi.fn();
  const unsubscribe = onWriteCompleted(listener);
  await apiRequest("/admin/x", { method: "POST" });
  expect(listener).toHaveBeenCalledTimes(1);
  await expect(apiRequest("/admin/x", { method: "POST" })).rejects.toBeInstanceOf(ApiRequestError);
  expect(listener).toHaveBeenCalledTimes(2);
  await apiRequest("/auth/logout", { method: "POST" });
  expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();
  await apiRequest("/admin/x", { method: "POST" });
  expect(listener).toHaveBeenCalledTimes(2);
});

test("코드와 메시지가 없는 서버 오류 본문에도 안내 문구를 붙입니다", async () => {
  respond(500, { timestamp: "2026-10-20T00:00:00Z", status: 500, error: "Internal Server Error", path: "/api/v1/attendance/me" });
  await expect(apiRequest("/attendance/me")).rejects.toMatchObject({
    status: 500, code: "REQUEST_FAILED", message: "서버에 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.",
  });
});

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

test("같은 GET을 1분 안에 다시 부르면 서버에 묻지 않고, 동시에 부르면 한 번만 보냅니다", async () => {
  const fetchMock = vi.fn().mockResolvedValue(ok([{ id: 1 }]));
  vi.stubGlobal("fetch", fetchMock);
  const [first, second] = await Promise.all([apiRequest("/notices"), apiRequest("/notices")]);
  expect(first).toBe(second);
  await apiRequest("/notices");
  await apiRequest("/notices?page=1");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("1분이 지나면 다시 받습니다", async () => {
  vi.useFakeTimers();
  try {
    const fetchMock = vi.fn().mockResolvedValue(ok([]));
    vi.stubGlobal("fetch", fetchMock);
    await apiRequest("/notices");
    vi.advanceTimersByTime(60_000);
    await apiRequest("/notices");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test("쓰기 요청이 끝나면 기억한 GET을 비웁니다", async () => {
  const fetchMock = vi.fn().mockResolvedValue(ok({ token: "csrf" }));
  vi.stubGlobal("fetch", fetchMock);
  await apiRequest("/notices");
  await apiRequest("/notices/1/poll/vote", { method: "POST" });
  await apiRequest("/notices");
  // GET, CSRF, POST, 다시 GET
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

test("실패한 GET과 cache: \"reload\"는 새로 받고, 세션 확인은 기억하지 않습니다", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
    .mockResolvedValue(ok({}));
  vi.stubGlobal("fetch", fetchMock);
  await expect(apiRequest("/events/1")).rejects.toBeInstanceOf(ApiRequestError);
  await apiRequest("/events/1");
  await apiRequest("/events/1", { cache: "reload" });
  await apiRequest("/auth/me");
  await apiRequest("/auth/me");
  expect(fetchMock).toHaveBeenCalledTimes(5);
});

test("취소 신호가 달린 GET은 기억하지 않습니다", async () => {
  const fetchMock = vi.fn().mockResolvedValue(ok([]));
  vi.stubGlobal("fetch", fetchMock);
  await apiRequest("/notices", { signal: new AbortController().signal });
  await apiRequest("/notices", { signal: new AbortController().signal });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

const noContent = { ok: true, status: 204, json: async () => undefined };
const csrfToken = (token: string) => ({ ok: true, json: async () => ({ token }) });
const sentTokens = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls
  .filter(([url]) => !String(url).endsWith("/auth/csrf"))
  .map(([, init]) => new Headers((init as RequestInit).headers).get("X-CSRF-TOKEN"));

test("연달아 저장해도 CSRF 토큰은 한 번만 받습니다", async () => {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => url.endsWith("/auth/csrf") ? csrfToken("first") : noContent);
  vi.stubGlobal("fetch", fetchMock);
  await Promise.all([apiRequest("/a", { method: "PUT" }), apiRequest("/b", { method: "PUT" })]);
  await apiRequest("/c", { method: "PUT" });
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(sentTokens(fetchMock)).toEqual(["first", "first", "first"]);
});

test("토큰이 거절되면 새로 받아 한 번만 다시 보냅니다", async () => {
  const rejected = { ok: false, status: 403, json: async () => ({ code: "CSRF_INVALID", message: "거절" }) };
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(csrfToken("stale")).mockResolvedValueOnce(rejected)
    .mockResolvedValueOnce(csrfToken("fresh")).mockResolvedValueOnce(noContent);
  vi.stubGlobal("fetch", fetchMock);
  await expect(apiRequest("/a", { method: "PUT" })).resolves.toBeUndefined();
  expect(sentTokens(fetchMock)).toEqual(["stale", "fresh"]);

  fetchMock.mockReset();
  fetchMock.mockResolvedValueOnce(rejected).mockResolvedValueOnce(csrfToken("newer")).mockResolvedValueOnce(rejected);
  await expect(apiRequest("/b", { method: "PUT" })).rejects.toMatchObject({ code: "CSRF_INVALID" });
  expect(sentTokens(fetchMock)).toEqual(["fresh", "newer"]);
});

test("로그인과 로그아웃 뒤에는 토큰을 새로 받습니다", async () => {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => url.endsWith("/auth/csrf") ? csrfToken("token") : noContent);
  vi.stubGlobal("fetch", fetchMock);
  await apiRequest("/auth/logout", { method: "POST" });
  await apiRequest("/a", { method: "PUT" });
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/csrf"))).toHaveLength(2);
});

// 입단 지원과 공개 화면은 단원이 아닌 사람이 씁니다. 401을 받아도 단원 로그인 화면으로 보내지 않습니다.
test.each(["/recruit/me", "/public/recruitment"])("%s의 401과 승인 필요 403은 화면을 옮기지 않습니다", async (path) => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { origin: "https://choir.example", pathname: "/apply", search: "", hash: "", replace } });
  respond(401, { code: "RECRUIT_LOGIN_REQUIRED", message: "구글 계정으로 로그인해 주세요." });
  await expect(apiRequest(path, { cache: "no-store" })).rejects.toMatchObject({ status: 401, code: "RECRUIT_LOGIN_REQUIRED" });
  respond(403, { code: "APPROVAL_REQUIRED", message: "승인 필요" });
  await expect(apiRequest(path, { cache: "no-store" })).rejects.toMatchObject({ status: 403 });
  expect(replace).not.toHaveBeenCalled();
});
