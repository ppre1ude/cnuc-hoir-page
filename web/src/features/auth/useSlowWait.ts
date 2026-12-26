import { useEffect, useState } from "react";
import { SLOW_AFTER_MS } from "./WaitingScore";

// 기다림이 3초를 넘기면 true가 되고, 기다림이 끝나면 다시 false입니다.
// 로그인 없이 보는 화면이 잠든 서버를 깨우는 동안 PageGate와 같은 안내를 띄우는 데 씁니다.
export function useSlowWait(waiting: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => { window.clearTimeout(timer); setSlow(false); };
  }, [waiting]);
  return waiting && slow;
}
