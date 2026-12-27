"use client";

import { BackLink, Button, Feedback, Linkify, PageHeader, Panel, Select, SkeletonRows, StatusBadge } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { Fragment, useEffect, useRef, useState } from "react";
import { shortDate } from "../../lib/seoulDate";
import { seoulDateKey } from "../event/events";
import { changes, getLedger, getLedgerHistory, logLabel, won, type Ledger, type LedgerEntry, type LedgerLog } from "./ledger";
import { LedgerDeleteForm, LedgerEntryForm } from "./LedgerEntryForm";
import styles from "./Ledger.module.css";

type RowForm = { id: number; mode: "edit" | "delete" };
const ADD_BUTTON = "ledger-add";
const rowButton = (id: number, mode: RowForm["mode"]) => `ledger-${id}-${mode}`;

// 회비 사용 내역입니다. 활동 단원은 잔액과 한 해의 수입, 지출을 보고, 고치거나 지운 줄의 기록을 펼쳐 봅니다.
// manage이면 총무와 단장이 쓰는 회비 관리 화면이 되어 같은 표에 쓰기, 고치기, 지우기가 붙습니다.
export function LedgerPage({ manage = false }: { manage?: boolean }) {
  // null이면 서버가 정하는 올해입니다.
  const [year, setYear] = useState<number | null>(null);
  // 어느 해의 표인지 함께 들고 있어, 해를 바꾼 직후 옛 표가 새 해의 것처럼 보이지 않습니다.
  const [loaded, setLoaded] = useState<{ key: string; data: Ledger } | null>(null);
  const [failed, setFailed] = useState("");
  const [reload, setReload] = useState(0);
  // 기록 보기, 줄의 폼, 새 내역 폼은 따로 엽니다. 하나를 연다고 다른 폼이 닫혀 쓰던 내용이 사라지면 안 됩니다.
  const [history, setHistory] = useState<number | null>(null);
  const [form, setForm] = useState<RowForm | null>(null);
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState("");
  const [stale, setStale] = useState("");
  // 쓰기 뒤 표를 다시 받는 동안에는 줄의 버튼을 잠급니다. 옛 판이 담긴 줄로 폼을 열면 방금 한 내 변경에 내가 막힙니다.
  const [refreshing, setRefreshing] = useState(false);
  // 줄의 폼이 저장을 기다리는 동안에도 줄의 버튼과 해 고르기를 잠급니다. 그사이 다른 줄의 폼을 열거나 해를 바꾸면
  // 기다리던 폼이 닫혀, 먼저 보낸 저장이 끝나면서 나중에 연 폼을 닫거나 실패한 것을 알릴 곳이 없어집니다.
  const [writing, setWriting] = useState(false);
  const locked = refreshing || writing;
  // 새 내역 폼이 저장을 기다리는 동안입니다. 새 내역 폼과 줄의 폼은 함께 열 수 있지만 저장은 한 번에 한 폼만 합니다.
  // 둘이 겹치면, 다른 해에 적힌 새 내역이 표를 그 해로 옮기면서 저장을 기다리던 줄의 폼이 사라져 그 저장이 실패해도 보이지 않습니다.
  const [creating, setCreating] = useState(false);
  const focusAfter = useRef<string | null>(null);
  const key = String(year);

  useEffect(() => {
    let alive = true;
    getLedger(year ?? undefined).then((data) => { if (alive) { setLoaded({ key: String(year), data }); setFailed(""); setRefreshing(false); } })
      .catch(() => { if (alive) { setFailed(String(year)); setRefreshing(false); } });
    return () => { alive = false; };
  }, [year, reload]);

  // 폼이 닫히면 그 폼을 연 버튼으로 초점을 돌려줍니다. 그 버튼이 없으면(지운 줄) 내역 쓰기 버튼으로 갑니다.
  // 표를 다시 받는 동안에는 줄의 버튼이 잠겨 초점을 받지 못하므로, 다 받은 뒤에 옮깁니다.
  useEffect(() => {
    const id = focusAfter.current;
    if (!id || refreshing) return;
    focusAfter.current = null;
    (document.getElementById(id) ?? document.getElementById(ADD_BUTTON))?.focus();
  });

  const data = loaded?.key === key ? loaded.data : null;
  const error = failed === key;
  const refresh = () => { setRefreshing(true); setReload((count) => count + 1); };
  // 저장한 줄이 지금 보는 해와 다른 해의 것이면 그 해의 표로 옮깁니다. 적은 줄이 안 보이면 안 들어간 줄 알고 다시 적게 됩니다.
  // 해를 옮길 때도 다시 받기를 함께 겁니다. 저장을 기다리는 사이에 이미 그 해로 옮겨 가 있으면 해가 그대로라,
  // 해만 바꿔서는 표를 다시 받지 않아 줄의 버튼이 잠긴 채 남습니다.
  const saved = (focus: string) => (message: string, entry?: LedgerEntry) => {
    focusAfter.current = focus;
    setDone(message);
    setStale("");
    const savedYear = entry ? Number(entry.occurredOn.slice(0, 4)) : null;
    if (savedYear !== null && data && savedYear !== data.year) setYear(savedYear);
    refresh();
  };
  // 그사이 다른 사람이 바꾼 줄입니다. 낡은 값이 담긴 폼을 닫고 알린 뒤 바뀐 표를 다시 받습니다.
  const outdated = (focus: string) => (message: string) => {
    focusAfter.current = focus;
    setForm(null);
    setDone("");
    setStale(message);
    refresh();
  };
  const toggleForm = (id: number, mode: RowForm["mode"]) => {
    setForm((current) => current?.id === id && current.mode === mode ? null : { id, mode });
    setDone("");
    setStale("");
  };
  const closeForm = (focus: string) => { focusAfter.current = focus; setForm(null); };

  const Shell = manage ? "section" : "main";
  return <Shell {...(manage ? {} : { id: "member-content", tabIndex: -1 })} className={manage ? ui.page : ui.readingPage}>
    {!manage && <BackLink href="/resources">← 자료실</BackLink>}
    <PageHeader title={manage ? "회비 관리" : "회비 사용 내역"}
      actions={manage ? <Button id={ADD_BUTTON} variant="primary" onClick={() => { setAdding(true); setDone(""); setStale(""); }}>내역 쓰기</Button> : undefined} />
    <p className={ui.muted}>{manage
      ? "여기 적은 내역은 활동 단원 모두가 자료실의 회비 사용 내역에서 봅니다. 고치거나 지울 때 적는 이유도 함께 보입니다."
      : "총무가 적는 합창단 회비의 수입과 지출입니다. 고치거나 지운 내역에는 표시가 남고, 기록 보기를 누르면 이유를 볼 수 있습니다."}</p>
    {done && <Feedback>{done}</Feedback>}
    {stale && <Feedback tone="error">{stale}</Feedback>}
    {adding && <Panel className={styles.newEntry}>
      <LedgerEntryForm locked={writing} onPending={setCreating} onSaved={(message, entry) => { setAdding(false); saved(ADD_BUTTON)(message, entry); }}
        onCancel={() => { focusAfter.current = ADD_BUTTON; setAdding(false); }} />
    </Panel>}
    {loaded && <div className={styles.year}>
      <label className={styles.yearLabel} htmlFor="ledger-year">해</label>
      <Select id="ledger-year" value={String(year ?? loaded.data.year)} disabled={writing}
        onChange={(event) => { setYear(Number(event.target.value)); setForm(null); setHistory(null); setDone(""); setStale(""); }}>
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
          const showHistory = history === entry.id;
          const mode = form?.id === entry.id ? form.mode : null;
          const hasHistory = entry.edited || entry.deleted;
          return <Fragment key={entry.id}>
            <tr className={entry.deleted ? styles.deleted : undefined}>
              <td>{shortDate(entry.occurredOn)}</td>
              {/* 이 칸에는 메모와 버튼도 들어 있습니다. 금액 칸마다 함께 읽히는 행 이름은 제목만 되게 이름을 따로 줍니다. */}
              <th scope="row" aria-label={entry.title}><div className={styles.cell}>
                <div className={styles.cellText}>
                  <span className={styles.title}>{entry.title}</span>
                  {entry.deleted ? <StatusBadge tone="negative" className={styles.badge}>삭제됨</StatusBadge>
                    : entry.edited && <StatusBadge tone="attention" className={styles.badge}>고침</StatusBadge>}
                  {entry.memo && <span className={styles.memo}><Linkify text={entry.memo} /></span>}
                </div>
                {(hasHistory || manage) && <span className={styles.rowActions}>
                  {hasHistory && <Button variant="ghost" size="small" aria-label={`${entry.title} 기록 보기`} aria-expanded={showHistory}
                    onClick={() => setHistory(showHistory ? null : entry.id)}>기록 보기</Button>}
                  {manage && !entry.deleted && <>
                    <Button id={rowButton(entry.id, "edit")} variant="ghost" size="small" disabled={locked} aria-label={`${entry.title} 고치기`}
                      aria-expanded={mode === "edit"} onClick={() => toggleForm(entry.id, "edit")}>고치기</Button>
                    <Button id={rowButton(entry.id, "delete")} variant="ghost" size="small" disabled={locked} aria-label={`${entry.title} 지우기`}
                      aria-expanded={mode === "delete"} onClick={() => toggleForm(entry.id, "delete")}>지우기</Button>
                  </>}
                </span>}
              </div></th>
              <td className={styles.amount}>{entry.kind === "INCOME" ? won(entry.amount) : ""}</td>
              <td className={styles.amount}>{entry.kind === "EXPENSE" ? won(entry.amount) : ""}</td>
            </tr>
            {(showHistory || mode) && <tr className={styles.detail}><td colSpan={4}>
              {showHistory && <LedgerHistory entry={entry} />}
              {mode === "edit" && <LedgerEntryForm entry={entry} locked={creating} onPending={setWriting}
                onSaved={(message, changed) => { setForm(null); saved(rowButton(entry.id, "edit"))(message, changed); }}
                onStale={outdated(rowButton(entry.id, "edit"))} onCancel={() => closeForm(rowButton(entry.id, "edit"))} />}
              {mode === "delete" && <LedgerDeleteForm entry={entry} locked={creating} onPending={setWriting}
                onDeleted={(message) => { setForm(null); saved(ADD_BUTTON)(message); }}
                onStale={outdated(rowButton(entry.id, "delete"))} onCancel={() => closeForm(rowButton(entry.id, "delete"))} />}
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

  // 펼쳐 둔 채 그 줄을 고치면 판이 바뀝니다. 그때 기록도 다시 받습니다.
  useEffect(() => {
    let alive = true;
    getLedgerHistory(entry.id).then((value) => { if (alive) { setLogs(value); setError(false); } }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [entry.id, entry.version]);

  return <div role="region" aria-label={`${entry.title} 기록`}>
    {error && <Feedback tone="error">기록을 불러오지 못했습니다. 닫았다가 다시 열어 주세요.</Feedback>}
    {!logs && !error && <SkeletonRows count={2} label="기록을 불러오는 중입니다." />}
    {/* 점을 지운 목록은 Safari VoiceOver가 목록으로 읽지 않아 role을 적어 둡니다. */}
    {logs && <ol role="list" className={styles.logs}>{logs.map((log, index) => <li key={index}>
      <p><strong>{logLabel[log.action]}</strong><span>{shortDate(seoulDateKey(log.at), true)}, {log.actor}</span></p>
      {log.reason && <p>이유: {log.reason}</p>}
      {log.action === "UPDATE" && index > 0 && <ul>{changes(logs[index - 1], log).map((change) =>
        <li key={change.label}>{change.label}: 고치기 전 {change.before}, 고친 뒤 {change.after}</li>)}</ul>}
    </li>)}</ol>}
  </div>;
}
