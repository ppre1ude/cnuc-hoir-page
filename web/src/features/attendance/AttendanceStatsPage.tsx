"use client";

import { Button, Feedback, PageHeader, Select, SkeletonRows } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { rosterDetail } from "../member/roles";
import { attendanceRate, currentTerm, getAdminAttendanceSummary, monthOptions, sortSummaries,
  type MemberAttendanceSummary, type Period, type SummarySort } from "./attendanceSummary";
import { PeriodSelect } from "./PeriodSelect";
import styles from "./AttendanceSummary.module.css";

const sorts: { value: SummarySort; label: string }[] = [
  { value: "name", label: "이름순" },
  { value: "missed", label: "미출석 많은 순" },
  { value: "late", label: "지각 많은 순" },
  { value: "rate", label: "출석률 낮은 순" },
];

// 운영진이 기간을 골라 단원별 연습 출석을 한 표로 봅니다. 숫자는 단원이 내 출석 기록에서 보는 것과 같은 계산입니다.
export function AttendanceStatsPage() {
  const [now] = useState(() => new Date());
  const [period, setPeriod] = useState<Period>(() => currentTerm(now));
  const [sort, setSort] = useState<SummarySort>("name");
  // 어느 기간의 표인지 함께 들고 있어, 기간을 바꾼 직후 옛 표가 새 기간의 것처럼 보이지 않습니다.
  const [loaded, setLoaded] = useState<{ key: string; rows: MemberAttendanceSummary[] } | null>(null);
  const [failed, setFailed] = useState("");
  const [retry, setRetry] = useState(0);
  const { from, to } = period;
  const key = `${from}~${to}`;

  useEffect(() => {
    let alive = true;
    getAdminAttendanceSummary({ from, to }).then((rows) => { if (alive) { setLoaded({ key: `${from}~${to}`, rows }); setFailed(""); } })
      .catch(() => { if (alive) setFailed(`${from}~${to}`); });
    return () => { alive = false; };
  }, [from, to, retry]);

  const rows = loaded?.key === key ? loaded.rows : null;
  const error = failed === key;
  const counted = rows?.some((row) => row.checkedIn + row.late + row.missed > 0);

  return <section className={ui.page}>
    <PageHeader title="출석 통계" />
    <p className={ui.muted}>정기연습과 비정기연습의 출석을 단원별로 셉니다. 출석률은 지각을 출석에 넣어 계산합니다.</p>
    <div className={styles.controls}>
      <PeriodSelect value={period} months={monthOptions(now)} onChange={setPeriod} />
      <div className={styles.period}>
        <label className={styles.periodLabel} htmlFor="attendance-sort">정렬</label>
        <Select id="attendance-sort" value={sort} onChange={(event) => setSort(event.target.value as SummarySort)}>
          {sorts.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>
      </div>
    </div>
    {error && <Feedback tone="error">출석 통계를 불러오지 못했습니다. <Button variant="secondary" onClick={() => { setFailed(""); setRetry((count) => count + 1); }}>다시 시도</Button></Feedback>}
    {!rows && !error && <SkeletonRows count={6} label="출석 통계를 불러오는 중입니다." />}
    {rows && !counted && <p className={ui.muted}>이 기간에 출석을 받은 연습이 없습니다.</p>}
    {rows && counted && <table className={styles.table}>
      <caption className={ui.srOnly}>단원별 연습 출석</caption>
      <thead><tr>
        <th scope="col">단원</th><th scope="col">출석</th><th scope="col">지각</th><th scope="col">미출석</th><th scope="col">출석률</th>
      </tr></thead>
      <tbody>{sortSummaries(rows, sort).map((row) => {
        const rate = attendanceRate(row);
        const detail = [rosterDetail(row), row.memberType === "OB" && "OB"].filter(Boolean).join(" ");
        return <tr key={row.memberId}>
          <th scope="row">{row.name}{detail && <small>{detail}</small>}</th>
          <td>{row.checkedIn}</td>
          <td>{row.late}</td>
          <td>{row.missed}</td>
          <td>{rate === null ? "" : `${rate}%`}</td>
        </tr>;
      })}</tbody>
    </table>}
  </section>;
}
