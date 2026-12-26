"use client";

import { BackLink, Button, Feedback, Linkify, PageHeader, Panel, Select, SkeletonRows, StatusBadge } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { Fragment, useEffect, useState } from "react";
import { seoulDay, shortDate } from "../../lib/seoulDate";
import { changes, getLedger, getLedgerHistory, logLabel, won, type Ledger, type LedgerEntry, type LedgerLog } from "./ledger";
import { LedgerDeleteForm, LedgerEntryForm } from "./LedgerEntryForm";
import styles from "./Ledger.module.css";

type Open = { id: number; mode: "history" | "edit" | "delete" };

// 회비 사용 내역입니다. 활동 단원은 잔액과 한 해의 수입, 지출을 보고, 고치거나 지운 줄의 기록을 펼쳐 봅니다.
// manage이면 총무와 단장이 쓰는 회비 관리 화면이 되어 같은 표에 쓰기, 고치기, 지우기가 붙습니다.
export function LedgerPage({ manage = false }: { manage?: boolean }) {
  // null이면 서버가 정하는 올해입니다.
  const [year, setYear] = useState<number | null>(null);
  // 어느 해의 표인지 함께 들고 있어, 해를 바꾼 직후 옛 표가 새 해의 것처럼 보이지 않습니다.
  const [loaded, setLoaded] = useState<{ key: string; data: Ledger } | null>(null);
  const [failed, setFailed] = useState("");
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState<Open | null>(null);
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState("");
  const key = String(year);

  useEffect(() => {
    let alive = true;
    getLedger(year ?? undefined).then((data) => { if (alive) { setLoaded({ key: String(year), data }); setFailed(""); } })
      .catch(() => { if (alive) setFailed(String(year)); });
    return () => { alive = false; };
  }, [year, reload]);

  const data = loaded?.key === key ? loaded.data : null;
  const error = failed === key;
  const toggle = (id: number, mode: Open["mode"]) => {
    setOpen((current) => current?.id === id && current.mode === mode ? null : { id, mode });
    setAdding(false);
    setDone("");
  };
  // 쓰기가 끝나면 폼을 닫고 같은 해를 다시 받습니다. 받는 동안에는 옛 표를 그대로 둡니다.
  const saved = (message: string) => { setOpen(null); setAdding(false); setDone(message); setReload((count) => count + 1); };

  const Shell = manage ? "section" : "main";
  return <Shell {...(manage ? {} : { id: "member-content", tabIndex: -1 })} className={manage ? ui.page : ui.readingPage}>
    {!manage && <BackLink href="/resources">← 자료실</BackLink>}
    <PageHeader title={manage ? "회비 관리" : "회비 사용 내역"}
      actions={manage ? <Button variant="primary" onClick={() => { setAdding(true); setOpen(null); setDone(""); }}>내역 쓰기</Button> : undefined} />
    <p className={ui.muted}>{manage
      ? "여기 적은 내역은 활동 단원 모두가 자료실의 회비 사용 내역에서 봅니다. 고치거나 지울 때 적는 이유도 함께 보입니다."
      : "총무가 적는 합창단 회비의 수입과 지출입니다. 고치거나 지운 내역에는 표시가 남고, 기록 보기를 누르면 이유를 볼 수 있습니다."}</p>
    {done && <Feedback>{done}</Feedback>}
    {adding && <Panel className={styles.newEntry}><LedgerEntryForm onSaved={saved} onCancel={() => setAdding(false)} /></Panel>}
    {loaded && <div className={styles.year}>
      <label className={styles.yearLabel} htmlFor="ledger-year">해</label>
      <Select id="ledger-year" value={String(year ?? loaded.data.year)}
        onChange={(event) => { setYear(Number(event.target.value)); setOpen(null); setDone(""); }}>
        {loaded.data.years.map((option) => <option key={option} value={option}>{option}년</option>)}
      </Select>
    </div>}
    {error && <Feedback tone="error">회비 내역을 불러오지 못했습니다. <Button variant="secondary" onClick={() => { setFailed(""); setReload((count) => count + 1); }}>다시 시도</Button></Feedback>}
    {!data && !error && <SkeletonRows count={5} label="회비 내역을 불러오는 중입니다." />}
    {data && <>
      <Panel className={styles.summary} role="region" aria-label="회비 요약">
        <dl className={styles.stats}>
          <div><dt>지금 잔액</dt><dd>{won(data.balance)}</dd></div>
          <div><dt>이 해 수입</dt><dd>{won(data.income)}</dd></div>
          <div><dt>이 해 지출</dt><dd>{won(data.expense)}</dd></div>
        </dl>
      </Panel>
      {data.entries.length === 0 && <p className={ui.muted}>이 해에 적힌 내역이 없습니다.</p>}
      {data.entries.length > 0 && <table className={styles.table}>
        <caption className={ui.srOnly}>{data.year}년 회비 내역</caption>
        <thead><tr>
          <th scope="col">날짜</th><th scope="col">내용</th><th scope="col" className={styles.amount}>수입</th><th scope="col" className={styles.amount}>지출</th>
        </tr></thead>
        <tbody>{data.entries.map((entry) => {
          const mode = open?.id === entry.id ? open.mode : null;
          const hasHistory = entry.edited || entry.deleted;
          return <Fragment key={entry.id}>
            <tr className={entry.deleted ? styles.deleted : undefined}>
              <td>{shortDate(entry.occurredOn)}</td>
              <th scope="row"><div className={styles.cell}>
                <div className={styles.cellText}>
                  <span className={styles.title}>{entry.title}</span>
                  {entry.deleted ? <StatusBadge tone="negative">삭제됨</StatusBadge> : entry.edited && <StatusBadge tone="attention">고침</StatusBadge>}
                  {entry.memo && <span className={styles.memo}><Linkify text={entry.memo} /></span>}
                </div>
                {(hasHistory || manage) && <span className={styles.rowActions}>
                  {hasHistory && <Button variant="ghost" size="small" aria-label={`${entry.title} 기록 보기`} aria-expanded={mode === "history"}
                    onClick={() => toggle(entry.id, "history")}>기록 보기</Button>}
                  {manage && !entry.deleted && <>
                    <Button variant="ghost" size="small" aria-label={`${entry.title} 고치기`} onClick={() => toggle(entry.id, "edit")}>고치기</Button>
                    <Button variant="ghost" size="small" aria-label={`${entry.title} 지우기`} onClick={() => toggle(entry.id, "delete")}>지우기</Button>
                  </>}
                </span>}
              </div></th>
              <td className={styles.amount}>{entry.kind === "INCOME" ? won(entry.amount) : ""}</td>
              <td className={styles.amount}>{entry.kind === "EXPENSE" ? won(entry.amount) : ""}</td>
            </tr>
            {mode && <tr className={styles.detail}><td colSpan={4}>
              {mode === "history" && <LedgerHistory entry={entry} />}
              {mode === "edit" && <LedgerEntryForm entry={entry} onSaved={saved} onCancel={() => setOpen(null)} />}
              {mode === "delete" && <LedgerDeleteForm entry={entry} onDeleted={saved} onCancel={() => setOpen(null)} />}
            </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>}
    </>}
  </Shell>;
}

// 한 줄을 쓰고 고치고 지운 기록입니다. 일어난 순서대로 보여 주고, 고친 줄은 바로 앞 기록과 견줘 달라진 칸을 적습니다.
function LedgerHistory({ entry }: { entry: LedgerEntry }) {
  const [logs, setLogs] = useState<LedgerLog[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    getLedgerHistory(entry.id).then((value) => { if (alive) setLogs(value); }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [entry.id]);

  return <div role="region" aria-label={`${entry.title} 기록`}>
    {error && <Feedback tone="error">기록을 불러오지 못했습니다. 닫았다가 다시 열어 주세요.</Feedback>}
    {!logs && !error && <SkeletonRows count={2} label="기록을 불러오는 중입니다." />}
    {logs && <ol className={styles.logs}>{logs.map((log, index) => <li key={index}>
      <p><strong>{logLabel[log.action]}</strong><span>{shortDate(seoulDay(log.at), true)}, {log.actor}</span></p>
      {log.reason && <p>이유: {log.reason}</p>}
      {log.action === "UPDATE" && index > 0 && <ul>{changes(logs[index - 1], log).map((change) =>
        <li key={change.label}>{change.label}: 고치기 전 {change.before}, 고친 뒤 {change.after}</li>)}</ul>}
    </li>)}</ol>}
  </div>;
}
