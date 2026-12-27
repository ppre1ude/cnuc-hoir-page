"use client";

import { Button, Feedback, Field, Form, Input, Select, Textarea } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useState, type FormEvent } from "react";
import { ApiRequestError } from "../../lib/api";
import { seoulDateKey } from "../event/events";
import { createLedgerEntry, deleteLedgerEntry, kindLabel, parseAmount, updateLedgerEntry, won, type LedgerEntry, type LedgerKind } from "./ledger";
import styles from "./Ledger.module.css";

const failure = (caught: unknown, fallback: string) => caught instanceof ApiRequestError ? caught.message : fallback;
// 그사이 다른 사람이 이 줄을 바꿨거나 지웠을 때의 거절입니다. 낡은 값이 담긴 폼을 그대로 두면 다시 눌러 덮어쓰게 됩니다.
const isStale = (caught: unknown): caught is ApiRequestError => caught instanceof ApiRequestError && caught.status === 409;

// 새 내역 쓰기와 고치기가 함께 쓰는 폼입니다. 고칠 때는 이유를 적어야 저장할 수 있고, 같은 해 안에서만 날짜를 바꿉니다.
// onPending은 저장을 기다리는 동안을 알립니다. 그동안 다른 줄의 폼이 열려 이 폼이 닫히면 저장 결과를 보여 줄 곳이 없어집니다.
// locked는 다른 폼이 저장을 기다리는 동안입니다. 그동안에는 이 폼을 저장할 수 없습니다. 한 번에 한 폼만 저장합니다.
export function LedgerEntryForm({ entry, locked, onSaved, onStale, onPending, onCancel }: {
  entry?: LedgerEntry; locked: boolean; onSaved: (message: string, saved: LedgerEntry) => void; onStale?: (message: string) => void;
  onPending: (pending: boolean) => void; onCancel: () => void;
}) {
  // 폼은 연 순간의 값을 담고 있습니다. 열어 둔 사이 표가 새로 와 이 줄의 판이 올라가도, 이 폼이 본 판을 보내야
  // 서버가 낡은 값으로 덮어쓰는 것을 막습니다.
  const [seenVersion] = useState(entry?.version ?? 0);
  const [occurredOn, setOccurredOn] = useState(() => entry?.occurredOn ?? seoulDateKey(new Date()));
  const [kind, setKind] = useState<LedgerKind>(entry?.kind ?? "EXPENSE");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [amountText, setAmountText] = useState(entry ? String(entry.amount) : "");
  const [memo, setMemo] = useState(entry?.memo ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const amount = parseAmount(amountText);
  const id = entry ? `ledger-${entry.id}` : "ledger-new";
  const year = entry?.occurredOn.slice(0, 4);
  const disabled = busy || locked || !occurredOn || !title.trim() || amount === null || (entry !== undefined && !reason.trim());

  async function save(event: FormEvent) {
    event.preventDefault();
    if (disabled || amount === null) return;
    const input = { occurredOn, kind, title: title.trim(), amount, memo: memo.trim() };
    setBusy(true);
    setError("");
    onPending(true);
    try {
      const saved = entry ? await updateLedgerEntry(entry.id, input, reason.trim(), seenVersion) : await createLedgerEntry(input);
      onSaved(entry ? "내역을 고쳤습니다." : "내역을 적었습니다.", saved);
    } catch (caught) {
      if (onStale && isStale(caught)) { onStale(caught.message); return; }
      setError(failure(caught, "내역을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요."));
      setBusy(false);
    } finally {
      onPending(false);
    }
  }

  return <Form onSubmit={save} noValidate aria-label={entry ? `${entry.title} 고치기` : "새 내역"}>
    <div className={styles.formRow}>
      {/* 해를 옮기면 그 줄이 원래 해의 표에서 표시 없이 빠집니다. 서버도 받지 않습니다. */}
      <Field id={`${id}-date`} label="날짜" hint={entry ? "같은 해 안에서만 고칠 수 있습니다. 해가 다르면 이 내역을 지우고 새로 적어 주세요." : undefined}>
        <Input type="date" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} required
          {...(year ? { min: `${year}-01-01`, max: `${year}-12-31` } : {})} />
      </Field>
      <Field id={`${id}-kind`} label="구분">
        <Select value={kind} onChange={(event) => setKind(event.target.value as LedgerKind)}>
          <option value="EXPENSE">{kindLabel.EXPENSE}</option>
          <option value="INCOME">{kindLabel.INCOME}</option>
        </Select>
      </Field>
      {/* 자릿수를 틀리지 않게, 읽은 금액을 쉼표를 넣어 바로 아래에 보여 줍니다. */}
      <Field id={`${id}-amount`} label="금액" hint={amount === null ? "원 단위 숫자로 적습니다." : won(amount)}>
        <Input inputMode="numeric" autoComplete="off" value={amountText} onChange={(event) => setAmountText(event.target.value)} required />
      </Field>
    </div>
    <Field id={`${id}-title`} label="내용">
      <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} required />
    </Field>
    <Field id={`${id}-memo`} label="메모" hint="영수증을 올린 드라이브 주소를 적으면 링크가 됩니다. 비워 둘 수 있습니다.">
      <Textarea value={memo} onChange={(event) => setMemo(event.target.value)} maxLength={1000} rows={2} />
    </Field>
    {entry && <Field id={`${id}-reason`} label="고친 이유" hint="단원이 보는 기록에 남습니다.">
      <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} required />
    </Field>}
    {error && <Feedback tone="error">{error}</Feedback>}
    <div className={ui.actions}>
      <Button variant="primary" type="submit" disabled={disabled}>저장</Button>
      <Button disabled={busy} onClick={onCancel}>취소</Button>
    </div>
  </Form>;
}

// 지울 때도 이유를 받습니다. 지운 줄은 목록에 남고 합계에서만 빠집니다.
export function LedgerDeleteForm({ entry, locked, onDeleted, onStale, onPending, onCancel }: {
  entry: LedgerEntry; locked: boolean; onDeleted: (message: string) => void; onStale: (message: string) => void;
  onPending: (pending: boolean) => void; onCancel: () => void;
}) {
  // 지우겠다고 한 것은 폼을 연 순간에 본 줄입니다. 그 뒤에 줄이 바뀌었으면 서버가 받지 않게, 그때 본 판을 보냅니다.
  const [seenVersion] = useState(entry.version);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove(event: FormEvent) {
    event.preventDefault();
    if (busy || locked || !reason.trim()) return;
    setBusy(true);
    setError("");
    onPending(true);
    try {
      await deleteLedgerEntry(entry.id, reason.trim(), seenVersion);
      onDeleted("내역을 지웠습니다.");
    } catch (caught) {
      if (isStale(caught)) { onStale(caught.message); return; }
      setError(failure(caught, "내역을 지우지 못했습니다. 잠시 후 다시 시도해 주세요."));
      setBusy(false);
    } finally {
      onPending(false);
    }
  }

  return <Form onSubmit={remove} noValidate aria-label={`${entry.title} 지우기`}>
    <p className={ui.muted}>지운 내역은 목록에 삭제됨으로 남고 합계에서 빠집니다. 다시 살릴 수 없으니, 잘못 지웠으면 새로 적어 주세요.</p>
    <Field id={`ledger-${entry.id}-delete-reason`} label="지우는 이유" hint="단원이 보는 기록에 남습니다.">
      <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} required />
    </Field>
    {error && <Feedback tone="error">{error}</Feedback>}
    <div className={ui.actions}>
      <Button variant="danger" type="submit" disabled={busy || locked || !reason.trim()}>지우기</Button>
      <Button disabled={busy} onClick={onCancel}>취소</Button>
    </div>
  </Form>;
}
