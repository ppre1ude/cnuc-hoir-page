"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "../../components/ui";
import type { PollSummary } from "./notices";
import styles from "./NoticeList.module.css";

// openOnly는 아직 마감 전인 투표만 보여 줄 때 씁니다. 화면을 열어 둔 채 마감되면 배지를 지웁니다.
export function NoticePollPreview({ id, poll, openOnly = false }: { id: string; poll: PollSummary; openOnly?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  const deadline = new Date(poll.closesAt).getTime();
  const closed = poll.closed || now >= deadline;
  useEffect(() => {
    if (closed) return;
    // 목록을 열어 둔 동안에도 마감 시각에 상태를 갱신한다.
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(deadline - now + 1, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [closed, deadline, now]);
  if (openOnly && closed) return null;
  const choice = poll.myChoice === 1 ? poll.firstOption : poll.myChoice === 2 ? poll.secondOption : null;
  const label = closed ? "마감" : choice ?? "응답 필요";
  // 응답을 기다리는 투표는 노란 배지로 띄워, 응답한 투표(초록)와 마감(회색) 사이에서 먼저 눈에 들게 합니다.
  const tone = closed ? "neutral" : choice ? "positive" : "attention";
  return <StatusBadge id={id} tone={tone} className={styles.pollBadge}>
    {label}{closed && choice && ` · ${choice}`}
  </StatusBadge>;
}
