import { apiRequest } from "../../lib/api";
import { detectInAppBrowser } from "../auth/inAppBrowser";

// unsupported: 이 브라우저로는 못 받음. needs-install: 아이폰은 홈 화면에 추가해야 받을 수 있음.
// blocked: 브라우저 설정에서 막힘. off: 받을 수 있지만 꺼짐. on: 이 기기에서 받는 중.
export type PushState = "unsupported" | "needs-install" | "blocked" | "off" | "on";
export type PushEnv = { inApp: boolean; ios: boolean; standalone: boolean; supported: boolean;
  permission: NotificationPermission; subscribed: boolean };

export function pushStateOf(env: PushEnv): PushState {
  if (env.inApp) return "unsupported";
  if (env.ios && !env.standalone) return "needs-install";
  if (!env.supported) return "unsupported";
  if (env.permission === "denied") return "blocked";
  return env.permission === "granted" && env.subscribed ? "on" : "off";
}

export function getPushConfig(): Promise<{ enabled: boolean; publicKey: string | null }> {
  return apiRequest<{ enabled: boolean; publicKey: string | null }>("/push/config");
}

function supported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function subscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function currentPushState(): Promise<PushState> {
  const can = supported();
  return pushStateOf({
    inApp: detectInAppBrowser(navigator.userAgent) !== null,
    // 아이패드는 맥으로 자기를 소개하므로 터치 지점으로 가려냅니다.
    ios: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    standalone: window.matchMedia?.("(display-mode: standalone)").matches === true
      || (navigator as { standalone?: boolean }).standalone === true,
    supported: can,
    permission: can ? Notification.permission : "default",
    subscribed: can && (await subscription()) !== null,
  });
}

function save(current: PushSubscription): Promise<void> {
  return apiRequest<void>("/push/subscriptions", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(current.toJSON()),
  });
}

// 서버가 주는 공개키는 base64url 글자입니다. 사파리는 바이트로 넘겨야 받습니다.
function keyBytes(publicKey: string): Uint8Array<ArrayBuffer> {
  const text = atob(publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

// 버튼을 누른 자리에서 불러야 합니다. 결과가 "on"이 아니면 알림은 켜지지 않은 것입니다.
export async function enablePush(publicKey: string): Promise<PushState> {
  // 사파리는 누른 직후가 아니면 허용 창을 띄우지 않습니다. 다른 기다림보다 먼저 묻습니다.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  // 처음 방문에서는 등록 직후 서비스 워커가 아직 켜지지 않았습니다. 켜지기 전에 구독하면 브라우저가 거절합니다.
  // 서비스 워커가 끝내 켜지지 않으면 ready는 영원히 기다립니다. 10초 뒤에는 실패로 끝내 버튼을 다시 쓸 수 있게 합니다.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("service worker did not start")), 10_000); }),
  ]).finally(() => clearTimeout(timer));
  const current = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  try {
    await save(current);
  } catch (error) {
    // 서버가 모르는 구독을 남겨 두면 화면은 켜짐인데 알림은 오지 않습니다.
    await current.unsubscribe().catch(() => {});
    throw error;
  }
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const current = await subscription();
  if (current) {
    // 서버에서 못 지워도 이 기기의 구독은 끊습니다. 남은 기록은 다음 발송 때 서버가 스스로 지웁니다.
    await apiRequest<void>("/push/subscriptions", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: current.endpoint }),
    }).catch(() => {});
    await current.unsubscribe();
  }
  return "off";
}

// 켜 둔 기기를 지금 로그인한 단원 앞으로 다시 맞춥니다. 같은 기기에서 다른 단원이 로그인했거나 서버 기록이 사라진 경우를 고칩니다.
// 쓰기 요청은 화면이 기억한 조회 결과를 비우므로, 화면을 옮길 때마다 보내지 않고 페이지를 연 뒤 한 번만 보냅니다.
let synced = false;
export async function syncPush(): Promise<void> {
  if (synced) return;
  synced = true;
  try {
    if (!supported() || Notification.permission !== "granted") return;
    const current = await subscription();
    if (current) await save(current);
  } catch {
    // 알림 맞추기가 실패해도 화면은 그대로 씁니다.
  }
}
