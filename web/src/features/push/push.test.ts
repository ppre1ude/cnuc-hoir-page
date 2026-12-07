import { beforeEach, describe, expect, test, vi } from "vitest";
import type { PushEnv } from "./push";

const apiRequest = vi.fn();
vi.mock("../../lib/api", () => ({ apiRequest: (...args: unknown[]) => apiRequest(...args) }));

// syncPush는 한 번만 보내려고 모듈에 상태를 둡니다. 테스트마다 새로 불러옵니다.
let push: typeof import("./push");

const KEY = "BHRikO84WcdDZrdi7-zB9R7wmhxSys7LjajX4DowfWlFK3vYwUXLxBnYwQ30a4XEOCbKyaPaUKczyEWlm3IYPMw";
const JSON_SUBSCRIPTION = { endpoint: "https://fcm.googleapis.com/fcm/send/a", expirationTime: null, keys: { p256dh: "p", auth: "a" } };

let calls: string[];
let subscription: { endpoint: string; toJSON: () => unknown; unsubscribe: ReturnType<typeof vi.fn> };
let existing: typeof subscription | null;
let requestPermission: ReturnType<typeof vi.fn>;
let subscribe: ReturnType<typeof vi.fn>;
let ready: Promise<unknown>;
let becomeReady: () => void;

function browser(permission: NotificationPermission) {
  calls = [];
  existing = null;
  subscription = { endpoint: JSON_SUBSCRIPTION.endpoint, toJSON: () => JSON_SUBSCRIPTION, unsubscribe: vi.fn().mockResolvedValue(true) };
  subscribe = vi.fn(async () => { calls.push("subscribe"); return subscription; });
  const registration = { pushManager: { subscribe, getSubscription: async () => existing } };
  ready = new Promise((resolve) => { becomeReady = () => resolve(registration); });
  requestPermission = vi.fn(async () => { calls.push("requestPermission"); return permission; });
  vi.stubGlobal("Notification", { permission, requestPermission });
  vi.stubGlobal("PushManager", class {});
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
    register: vi.fn(async () => { calls.push("register"); return registration; }),
    getRegistration: async () => registration,
    get ready() { return ready; },
  } });
}

beforeEach(async () => {
  apiRequest.mockReset().mockResolvedValue(undefined);
  browser("default");
  vi.resetModules();
  push = await import("./push");
});

const saved = () => apiRequest.mock.calls.filter(([, init]) => init?.method === "PUT");
const removed = () => apiRequest.mock.calls.filter(([, init]) => init?.method === "DELETE");

describe("pushStateOf", () => {
  const base: PushEnv = { inApp: false, ios: false, standalone: false, supported: true, permission: "default", subscribed: false };
  test.each<[string, Partial<PushEnv>, string]>([
    ["앱 안 브라우저", { inApp: true, permission: "granted", subscribed: true }, "unsupported"],
    ["아이폰 사파리 탭", { ios: true, supported: false }, "needs-install"],
    ["아이폰 홈 화면 앱인데 기능 없음(옛 버전)", { ios: true, standalone: true, supported: false }, "unsupported"],
    ["아이폰 홈 화면 앱", { ios: true, standalone: true }, "off"],
    ["기능 없는 브라우저", { supported: false }, "unsupported"],
    ["거부됨", { permission: "denied" }, "blocked"],
    ["허용과 구독", { permission: "granted", subscribed: true }, "on"],
    ["허용인데 구독 없음", { permission: "granted" }, "off"],
    ["아직 안 물음", {}, "off"],
  ])("%s", (_name, env, state) => {
    expect(push.pushStateOf({ ...base, ...env })).toBe(state);
  });
});

describe("enablePush", () => {
  test("asks permission first", async () => {
    browser("granted");
    becomeReady();
    await push.enablePush(KEY);
    expect(calls).toEqual(["requestPermission", "register", "subscribe"]);
  });

  test("stays off when the prompt is dismissed", async () => {
    expect(await push.enablePush(KEY)).toBe("off");
    expect(subscribe).not.toHaveBeenCalled();
    expect(saved()).toHaveLength(0);
  });

  test("reports blocked", async () => {
    browser("denied");
    expect(await push.enablePush(KEY)).toBe("blocked");
    expect(subscribe).not.toHaveBeenCalled();
  });

  // 처음 방문에서는 등록 직후 서비스 워커가 아직 켜지지 않아, 바로 구독하면 브라우저가 거절합니다.
  test("waits for the service worker before subscribing", async () => {
    browser("granted");
    const enabling = push.enablePush(KEY);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(subscribe).not.toHaveBeenCalled();
    becomeReady();
    expect(await enabling).toBe("on");
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  // 서비스 워커가 끝내 켜지지 않으면 브라우저는 영원히 기다립니다. 버튼이 눌린 채 멈추지 않게 10초 뒤 실패로 끝냅니다.
  test("gives up when the service worker never starts", async () => {
    browser("granted");
    vi.useFakeTimers();
    try {
      const failed = expect(push.enablePush(KEY)).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(10_000);
      await failed;
      expect(subscribe).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("saves the device", async () => {
    browser("granted");
    becomeReady();
    expect(await push.enablePush(KEY)).toBe("on");
    const options = subscribe.mock.calls[0][0];
    expect(options.userVisibleOnly).toBe(true);
    expect(options.applicationServerKey).toHaveLength(65);
    expect(saved()).toEqual([["/push/subscriptions",
      { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(JSON_SUBSCRIPTION) }]]);
  });

  test("rolls back when saving fails", async () => {
    browser("granted");
    becomeReady();
    apiRequest.mockRejectedValue(new Error("저장 실패"));
    await expect(push.enablePush(KEY)).rejects.toThrow("저장 실패");
    expect(subscription.unsubscribe).toHaveBeenCalled();
  });
});

describe("disablePush", () => {
  test("removes both sides", async () => {
    browser("granted");
    existing = subscription;
    expect(await push.disablePush()).toBe("off");
    expect(removed()).toEqual([["/push/subscriptions",
      { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) }]]);
    expect(subscription.unsubscribe).toHaveBeenCalled();
  });

  test("still turns off on this device when the server is unreachable", async () => {
    browser("granted");
    existing = subscription;
    apiRequest.mockRejectedValue(new Error("연결 실패"));
    expect(await push.disablePush()).toBe("off");
    expect(subscription.unsubscribe).toHaveBeenCalled();
  });

  test("does nothing without a subscription", async () => {
    expect(await push.disablePush()).toBe("off");
    expect(removed()).toHaveLength(0);
  });
});

describe("syncPush", () => {
  test("saves the device again when it is on", async () => {
    browser("granted");
    existing = subscription;
    await push.syncPush();
    expect(saved()).toHaveLength(1);
  });

  test("runs once per page load", async () => {
    browser("granted");
    existing = subscription;
    await push.syncPush();
    await push.syncPush();
    expect(saved()).toHaveLength(1);
  });

  test("does nothing when there is no subscription", async () => {
    browser("granted");
    await push.syncPush();
    expect(saved()).toHaveLength(0);
  });

  test("does nothing before permission is granted", async () => {
    existing = subscription;
    await push.syncPush();
    expect(saved()).toHaveLength(0);
  });

  test("swallows a failed save", async () => {
    browser("granted");
    existing = subscription;
    apiRequest.mockRejectedValue(new Error("저장 실패"));
    await expect(push.syncPush()).resolves.toBeUndefined();
  });
});

describe("currentPushState", () => {
  test("is on when permission is granted and the device is subscribed", async () => {
    browser("granted");
    existing = subscription;
    expect(await push.currentPushState()).toBe("on");
  });

  test("is off when the device is not subscribed", async () => {
    browser("granted");
    expect(await push.currentPushState()).toBe("off");
  });

  test("is unsupported in an in-app browser", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0");
    expect(await push.currentPushState()).toBe("unsupported");
    vi.restoreAllMocks();
  });
});
