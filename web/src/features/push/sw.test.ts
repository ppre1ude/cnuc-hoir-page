import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";

// 서비스 워커는 브라우저 밖에서 따로 도는 파일이라, 글로 읽어 가짜 self 위에서 실행합니다.
const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");

type Listener = (event: Record<string, unknown>) => void;
let listeners: Record<string, Listener>;
let showNotification: ReturnType<typeof vi.fn>;
let matchAll: ReturnType<typeof vi.fn>;
let openWindow: ReturnType<typeof vi.fn>;

beforeEach(() => {
  listeners = {};
  showNotification = vi.fn().mockResolvedValue(undefined);
  matchAll = vi.fn().mockResolvedValue([]);
  openWindow = vi.fn().mockResolvedValue(null);
  const self = {
    addEventListener: (type: string, listener: Listener) => { listeners[type] = listener; },
    registration: { showNotification },
    clients: { matchAll, openWindow },
  };
  new Function("self", source)(self);
});

async function push(data: unknown) {
  let done: Promise<unknown> = Promise.resolve();
  listeners.push({ data, waitUntil: (promise: Promise<unknown>) => { done = promise; } });
  await done;
}

async function click(url: unknown) {
  const close = vi.fn();
  let done: Promise<unknown> = Promise.resolve();
  listeners.notificationclick({ notification: { close, data: { url } }, waitUntil: (promise: Promise<unknown>) => { done = promise; } });
  await done;
  return close;
}

const fallback = ["새 공지가 올라왔습니다", { body: undefined, tag: undefined, icon: "/app-icon/192", data: { url: "/notices" } }];

test("shows the notice", async () => {
  await push({ json: () => ({ title: "연습 안내", body: "토요일 2시", url: "/notices?notice=7", tag: "notice-7" }) });
  expect(showNotification).toHaveBeenCalledWith("연습 안내",
    { body: "토요일 2시", tag: "notice-7", icon: "/app-icon/192", data: { url: "/notices?notice=7" } });
});

test("shows a fallback when the push is empty", async () => {
  await push(null);
  expect(showNotification).toHaveBeenCalledWith(...fallback);
});

test("shows a fallback when the push is not JSON", async () => {
  await push({ json: () => { throw new SyntaxError("not json"); } });
  expect(showNotification).toHaveBeenCalledWith(...fallback);
});

test("shows a fallback when the title is missing", async () => {
  await push({ json: () => ({ body: "제목 없음" }) });
  expect(showNotification).toHaveBeenCalledWith(...fallback);
});

test("opens the notice on click", async () => {
  const close = await click("/notices?notice=7");
  expect(close).toHaveBeenCalled();
  expect(openWindow).toHaveBeenCalledWith("/notices?notice=7");
});

test("reuses an open window", async () => {
  const client = { navigate: vi.fn().mockResolvedValue(null), focus: vi.fn().mockResolvedValue(null) };
  matchAll.mockResolvedValue([client]);
  await click("/notices?notice=7");
  expect(client.navigate).toHaveBeenCalledWith("/notices?notice=7");
  expect(client.focus).toHaveBeenCalled();
  expect(openWindow).not.toHaveBeenCalled();
});

// 창을 옮기면 브라우저는 새 창 객체를 돌려주고 옛 객체는 더 쓸 수 없습니다. 옛 객체를 앞으로 가져오려 하면 실패해
// 다른 창까지 옮기고 새 창도 열게 됩니다.
test("focuses the window it just moved", async () => {
  const moved = { focus: vi.fn().mockResolvedValue(null) };
  const first = { navigate: vi.fn().mockResolvedValue(moved), focus: vi.fn().mockRejectedValue(new TypeError("client was not found")) };
  const second = { navigate: vi.fn().mockResolvedValue(null), focus: vi.fn().mockResolvedValue(null) };
  matchAll.mockResolvedValue([first, second]);
  await click("/notices?notice=7");
  expect(moved.focus).toHaveBeenCalled();
  expect(second.navigate).not.toHaveBeenCalled();
  expect(openWindow).not.toHaveBeenCalled();
});

test("opens a new window when the open one cannot be moved", async () => {
  matchAll.mockResolvedValue([{ navigate: vi.fn().mockRejectedValue(new TypeError("not controlled")), focus: vi.fn() }]);
  await click("/notices?notice=7");
  expect(openWindow).toHaveBeenCalledWith("/notices?notice=7");
});

test.each(["https://evil.test/", "//evil.test", "/\\evil.test", "javascript:alert(1)", undefined, 7])(
  "ignores an outside address %s", async (url) => {
    await click(url);
    expect(openWindow).toHaveBeenCalledWith("/notices");
  });
