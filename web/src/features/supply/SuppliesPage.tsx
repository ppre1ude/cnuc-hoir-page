"use client";

import { BackLink, Button, Feedback, Field, Form, Input, List, PageHeader, Panel, Row, SkeletonRows, StatusBadge } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiRequestError } from "../../lib/api";
import { shortDate } from "../../lib/seoulDate";
import { seoulDateKey } from "../event/events";
import { borrowSupply, createSupply, deleteSupply, getSupplies, parseQuantity, returnLoan, stockLabel, updateSupply, type SupplyItem } from "./supplies";
import styles from "./Supply.module.css";

const failure = (caught: unknown) => caught instanceof ApiRequestError ? caught.message : "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
const ADD_BUTTON = "supply-add";
const editButton = (id: number) => `supply-${id}-edit`;

// 동아리방 비품입니다. 활동 단원은 남은 수량과 빌려 간 사람을 보고 직접 빌리고 반납합니다.
// manage이면 비품 담당이 쓰는 비품 관리 화면이 되어 비품을 더하고 고치고 지우며, 반납을 잊은 대여를 대신 정리합니다.
export function SuppliesPage({ manage = false }: { manage?: boolean }) {
  const [items, setItems] = useState<SupplyItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  // 새 비품 폼과 고치는 폼은 따로 엽니다. 하나를 연다고 다른 폼이 닫혀 쓰던 내용이 사라지면 안 됩니다.
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  // 폼이 저장을 기다리는 동안에도 목록의 버튼을 잠급니다. 그사이 다른 비품의 고치기를 열면 기다리던 폼이 닫혀,
  // 먼저 보낸 저장이 끝나면서 나중에 연 폼을 닫거나 실패한 것을 알릴 곳이 없어집니다.
  // saving은 고치는 폼, creating은 새 비품 폼이 기다리는 동안입니다. 두 폼은 함께 열 수 있지만 저장은 한 번에 한 폼만 합니다.
  // 둘이 겹치면 먼저 끝난 폼이 잠금을 풀어 버립니다.
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const locked = busy || saving || creating;
  const focusAfter = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    getSupplies().then((value) => { if (alive) { setItems(value); setFailed(false); setBusy(false); } })
      .catch(() => { if (alive) { setFailed(true); setBusy(false); } });
    return () => { alive = false; };
  }, [reload]);

  // 폼이 닫히면 그 폼을 연 버튼으로 초점을 돌려줍니다. 목록을 다시 받는 동안에는 버튼이 잠겨 있어, 다 받은 뒤에 옮깁니다.
  useEffect(() => {
    const id = focusAfter.current;
    if (!id || busy) return;
    focusAfter.current = null;
    (document.getElementById(id) ?? document.getElementById(ADD_BUTTON))?.focus();
  });

  // 되든 안 되든 목록을 다시 받습니다. 거절은 대개 그사이 다른 사람이 먼저 빌렸거나 반납했다는 뜻입니다.
  // 버튼은 목록을 다시 받은 뒤에 풉니다. 옛 목록의 빌리기를 한 번 더 누르면 빌려졌는데도 이미 빌렸다고 뜹니다.
  async function act(run: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true);
    setDone("");
    setError("");
    try {
      await run();
      setDone(message);
    } catch (caught) {
      setError(failure(caught));
    }
    setReload((count) => count + 1);
  }
  const saved = (focus: string) => (message: string) => {
    focusAfter.current = focus;
    setError("");
    setDone(message);
    setBusy(true);
    setReload((count) => count + 1);
  };
  const remove = (item: SupplyItem) => {
    if (window.confirm("이 비품을 목록에서 지울까요?")) void act(() => deleteSupply(item.id), "비품을 지웠습니다.");
  };

  const Shell = manage ? "section" : "main";
  return <Shell {...(manage ? {} : { id: "member-content", tabIndex: -1 })} className={manage ? ui.page : ui.readingPage}>
    {!manage && <BackLink href="/resources">← 자료실</BackLink>}
    <PageHeader title={manage ? "비품 관리" : "비품 대여"}
      actions={manage ? <Button id={ADD_BUTTON} variant="primary" onClick={() => { setAdding(true); setDone(""); setError(""); }}>비품 더하기</Button> : undefined} />
    <p className={ui.muted}>{manage
      ? "비품을 더하고 수량과 보관 위치를 고칩니다. 반납을 잊은 대여는 빌려 간 사람 옆의 반납 처리로 정리합니다."
      : "동아리방 비품을 가져갈 때 빌리기를, 제자리에 돌려놓은 뒤 반납을 눌러 주세요. 누가 빌려 갔는지는 활동 단원 모두에게 보입니다."}</p>
    {done && <Feedback>{done}</Feedback>}
    {error && <Feedback tone="error">{error}</Feedback>}
    {adding && <Panel className={styles.newItem}>
      <SupplyItemForm locked={saving} onPending={setCreating} onSaved={(message) => { setAdding(false); saved(ADD_BUTTON)(message); }}
        onCancel={() => { focusAfter.current = ADD_BUTTON; setAdding(false); }} />
    </Panel>}
    {failed && <Feedback tone="error">비품 목록을 불러오지 못했습니다. <Button variant="secondary" onClick={() => { setFailed(false); setItems(null); setReload((count) => count + 1); }}>다시 시도</Button></Feedback>}
    {!items && !failed && <SkeletonRows count={4} label="비품 목록을 불러오는 중입니다." />}
    {items && !failed && items.length === 0 && <p className={ui.muted}>{manage ? "등록된 비품이 없습니다. 비품 더하기로 첫 비품을 올려 주세요." : "등록된 비품이 없습니다."}</p>}
    {items && !failed && items.length > 0 && <List as="ul" aria-label="비품 목록">{items.map((item) => {
      const mine = item.loans.find((loan) => loan.mine);
      return <Row as="li" key={item.id} className={styles.item}>
        <div className={styles.itemText}>
          <div className={styles.itemHead}>
            <h2>{item.name}</h2>
            {mine && !manage && <StatusBadge tone="positive">내가 빌림</StatusBadge>}
          </div>
          {item.note && <p className={styles.note}>{item.note}</p>}
          <p className={styles.stock}>{stockLabel(item)}</p>
          {item.loans.length > 0 && <div className={styles.borrowers}>
            <span aria-hidden="true">빌려 간 사람</span>
            <ul role="list" aria-label={`${item.name} 빌려 간 사람`}>{item.loans.map((loan) => <li key={loan.id}>
              {loan.memberName} ({shortDate(seoulDateKey(loan.borrowedAt))})
              {manage && <Button variant="ghost" size="small" disabled={locked} aria-label={`${loan.memberName} ${item.name} 반납 처리`}
                onClick={() => act(() => returnLoan(loan.id), "반납 처리했습니다.")}>반납 처리</Button>}
            </li>)}</ul>
          </div>}
        </div>
        <div className={styles.itemActions}>
          {!manage && mine && <Button variant="primary" disabled={locked} aria-label={`${item.name} 반납`}
            onClick={() => act(() => returnLoan(mine.id), "반납했습니다.")}>반납</Button>}
          {!manage && !mine && item.available > 0 && <Button disabled={locked} aria-label={`${item.name} 빌리기`}
            onClick={() => act(() => borrowSupply(item.id), "빌렸습니다. 제자리에 돌려놓은 뒤 반납을 눌러 주세요.")}>빌리기</Button>}
          {manage && <>
            <Button id={editButton(item.id)} variant="ghost" size="small" disabled={locked} aria-label={`${item.name} 고치기`} aria-expanded={editing === item.id}
              onClick={() => { setEditing(editing === item.id ? null : item.id); setDone(""); setError(""); }}>고치기</Button>
            <Button variant="ghost" size="small" disabled={locked} aria-label={`${item.name} 지우기`} onClick={() => remove(item)}>지우기</Button>
          </>}
        </div>
        {manage && editing === item.id && <div className={styles.editForm}>
          <SupplyItemForm item={item} locked={creating} onPending={setSaving} onSaved={(message) => { setEditing(null); saved(editButton(item.id))(message); }}
            onCancel={() => { focusAfter.current = editButton(item.id); setEditing(null); }} />
        </div>}
      </Row>;
    })}</List>}
  </Shell>;
}

// 새 비품과 고치기가 함께 쓰는 폼입니다. onPending은 저장을 기다리는 동안을 알립니다.
// locked는 다른 폼이 저장을 기다리는 동안입니다. 그동안에는 이 폼을 저장할 수 없습니다.
function SupplyItemForm({ item, locked, onSaved, onPending, onCancel }: {
  item?: SupplyItem; locked: boolean; onSaved: (message: string) => void; onPending: (pending: boolean) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [quantityText, setQuantityText] = useState(item ? String(item.quantity) : "1");
  const [note, setNote] = useState(item?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const quantity = parseQuantity(quantityText);
  const id = item ? `supply-${item.id}` : "supply-new";
  const disabled = busy || locked || !name.trim() || quantity === null;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (disabled || quantity === null) return;
    const input = { name: name.trim(), note: note.trim(), quantity };
    setBusy(true);
    setError("");
    onPending(true);
    try {
      if (item) await updateSupply(item.id, input);
      else await createSupply(input);
      onSaved(item ? "비품을 고쳤습니다." : "비품을 더했습니다.");
    } catch (caught) {
      setError(failure(caught));
      setBusy(false);
    } finally {
      onPending(false);
    }
  }

  return <Form onSubmit={save} noValidate aria-label={item ? `${item.name} 고치기` : "새 비품"}>
    <div className={styles.formRow}>
      <Field id={`${id}-name`} label="이름">
        <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
      </Field>
      <Field id={`${id}-quantity`} label="수량" hint="빌려줄 수 있는 개수입니다.">
        <Input type="number" inputMode="numeric" min={1} max={999} value={quantityText} onChange={(event) => setQuantityText(event.target.value)} required />
      </Field>
    </div>
    <Field id={`${id}-note`} label="메모" hint="보관 위치처럼 빌리는 사람이 알아야 할 것을 적습니다. 비워 둘 수 있습니다.">
      <Input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} />
    </Field>
    {error && <Feedback tone="error">{error}</Feedback>}
    <div className={ui.actions}>
      <Button variant="primary" type="submit" disabled={disabled}>저장</Button>
      <Button disabled={busy} onClick={onCancel}>취소</Button>
    </div>
  </Form>;
}
