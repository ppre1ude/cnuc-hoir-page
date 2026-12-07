"use client";

import { useEffect, useState } from "react";
import { Button, Callout, Feedback } from "../../components/ui";
import { detectInAppBrowser, openExternally } from "../auth/inAppBrowser";
import { currentPushState, disablePush, enablePush, getPushConfig, syncPush, type PushState } from "./push";
import styles from "./PushCard.module.css";

const MESSAGE: Record<PushState, string> = {
  off: "새 공지가 올라오면 이 기기로 알려 드립니다.",
  on: "이 기기에서 공지 알림을 받고 있습니다.",
  "needs-install": "아이폰은 홈 화면에 추가해야 알림을 받을 수 있습니다.",
  blocked: "이 브라우저에서 알림이 꺼져 있습니다. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.",
  unsupported: "이 화면에서는 알림을 받을 수 없습니다. Safari나 Chrome에서 열어 주세요.",
};

// 홈과 공지 화면 맨 위에 둡니다. 알림은 기기마다 켜는 것이라, 지금 이 기기의 상태만 보여 줍니다.
export function PushCard() {
  const [view, setView] = useState<{ state: PushState; publicKey: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([getPushConfig(), currentPushState()]).then(([config, state]) => {
      // 서버에 알림 키가 없으면 기능이 꺼진 것이라 카드를 그리지 않습니다.
      if (!alive || !config.enabled || !config.publicKey) return;
      setView({ state, publicKey: config.publicKey });
      if (state === "on") void syncPush();
    }).catch(() => {
      // 설정을 못 읽으면 카드 없이 화면을 그대로 씁니다.
    });
    // 설정에서 알림을 허용하고 돌아온 사람은 새로 고치지 않아도 바뀐 상태를 봐야 합니다.
    function refresh() {
      if (document.visibilityState !== "visible") return;
      currentPushState().then((state) => { if (alive) setView((shown) => shown && { ...shown, state }); }).catch(() => {});
    }
    document.addEventListener("visibilitychange", refresh);
    return () => { alive = false; document.removeEventListener("visibilitychange", refresh); };
  }, []);

  if (!view) return null;
  const { state, publicKey } = view;

  // 사파리는 누른 직후에만 허용 창을 띄웁니다. enablePush를 다른 기다림 없이 바로 부릅니다.
  async function change(action: () => Promise<PushState>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      setView({ state: next, publicKey });
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const reopen = state === "unsupported" ? detectInAppBrowser(navigator.userAgent)?.reopen : null;

  return <Callout className={`${styles.card} ${state === "on" ? styles.compact : ""}`} aria-label="공지 알림">
    <div className={styles.text}>
      <p><strong className={styles.title}>공지 알림</strong>{" "}{MESSAGE[state]}</p>
      {state === "needs-install" && <ol className={styles.steps}>
        <li>아래 공유 버튼을 누릅니다.</li>
        <li>&quot;홈 화면에 추가&quot;를 고릅니다.</li>
        <li>홈 화면의 합창단 아이콘으로 다시 엽니다.</li>
      </ol>}
      {error && <Feedback tone="error">{error}</Feedback>}
    </div>
    {state === "off" && <Button variant="primary" disabled={busy}
      onClick={() => change(() => enablePush(publicKey), "알림을 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.")}>공지 알림 받기</Button>}
    {state === "on" && <Button variant="ghost" size="small" disabled={busy}
      onClick={() => change(disablePush, "알림을 끄지 못했습니다. 잠시 뒤 다시 시도해 주세요.")}>알림 끄기</Button>}
    {reopen && <Button onClick={() => openExternally(reopen(window.location.href))}>다른 브라우저에서 열기</Button>}
  </Callout>;
}
