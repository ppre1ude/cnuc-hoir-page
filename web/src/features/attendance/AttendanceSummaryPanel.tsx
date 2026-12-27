"use client";

import { Button, Feedback, Panel, Skeleton } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { attendanceRate, currentTerm, getMyAttendanceSummary, monthOptions, type AttendanceCounts, type Period } from "./attendanceSummary";
import { PeriodSelect } from "./PeriodSelect";
import styles from "./AttendanceSummary.module.css";

// 내 출석 기록 맨 위의 요약입니다. 고른 기간의 전체연습에서 출석, 지각, 미출석을 세어 보여 줍니다.
export function AttendanceSummaryPanel() {
  const [now] = useState(() => new Date());
  const [period, setPeriod] = useState<Period>(() => currentTerm(now));
  // 어느 기간의 숫자인지 함께 들고 있어, 기간을 바꾼 직후 옛 숫자가 새 기간의 것처럼 보이지 않습니다.
  const [loaded, setLoaded] = useState<{ key: string; counts: AttendanceCounts } | null>(null);
  const [failed, setFailed] = useState("");
  const [retry, setRetry] = useState(0);
  const { from, to } = period;
  const key = `${from}~${to}`;

  useEffect(() => {
    let alive = true;
    getMyAttendanceSummary({ from, to }).then((counts) => { if (alive) { setLoaded({ key: `${from}~${to}`, counts }); setFailed(""); } })
      .catch(() => { if (alive) setFailed(`${from}~${to}`); });
    return () => { alive = false; };
  }, [from, to, retry]);

  const counts = loaded?.key === key ? loaded.counts : null;
  const error = failed === key;
  const rate = counts && attendanceRate(counts);
  const value = (number: number | undefined) => number ?? <Skeleton width="2ch" />;

  return <Panel className={styles.summary} role="region" aria-label="연습 출석 요약">
    <PeriodSelect value={period} months={monthOptions(now)} onChange={setPeriod} />
    {error ? <Feedback tone="error">출석 요약을 불러오지 못했습니다. <Button variant="secondary" onClick={() => { setFailed(""); setRetry((count) => count + 1); }}>다시 시도</Button></Feedback>
      : <dl className={styles.stats}>
        <div><dt>출석</dt><dd>{value(counts?.checkedIn)}</dd></div>
        <div><dt>지각</dt><dd>{value(counts?.late)}</dd></div>
        <div><dt>미출석</dt><dd>{value(counts?.missed)}</dd></div>
        <div><dt>출석률</dt><dd>{!counts ? <Skeleton width="3ch" /> : rate === null ? <span className={styles.none}>기록 없음</span> : `${rate}%`}</dd></div>
      </dl>}
    <p className={ui.muted}>정기연습과 비정기연습만 셉니다. 출석률은 지각을 출석에 넣어 계산합니다.</p>
  </Panel>;
}
