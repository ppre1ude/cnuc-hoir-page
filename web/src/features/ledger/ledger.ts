import { apiRequest } from "../../lib/api";
import { shortDate } from "../../lib/seoulDate";

export type LedgerKind = "INCOME" | "EXPENSE";
// version은 화면이 이 줄을 본 판입니다. 고치거나 지울 때 돌려보내면, 그사이 다른 사람이 바꾼 줄은 서버가 받지 않습니다.
export type LedgerEntry = {
  id: number; occurredOn: string; kind: LedgerKind; title: string; amount: number; memo: string; deleted: boolean; edited: boolean;
  version: number;
};
// balance는 모든 해의 잔액이고, income과 expense, entries는 고른 해(year)의 것입니다.
export type Ledger = { balance: number; years: number[]; year: number; income: number; expense: number; entries: LedgerEntry[] };
// 값은 그 일이 끝난 뒤의 모습입니다. 바로 앞 기록과 견주면 바뀐 칸이 나옵니다.
export type LedgerLog = {
  action: "CREATE" | "UPDATE" | "DELETE"; occurredOn: string; kind: LedgerKind; title: string; amount: number; memo: string;
  reason: string | null; actor: string; at: string;
};
export type LedgerInput = { occurredOn: string; kind: LedgerKind; title: string; amount: number; memo: string };

export const kindLabel: Record<LedgerKind, string> = { INCOME: "수입", EXPENSE: "지출" };
export const logLabel: Record<LedgerLog["action"], string> = { CREATE: "적음", UPDATE: "고침", DELETE: "지움" };

export const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;

// 금액 칸에 적은 글자를 원 단위 정수로 읽습니다. 쉼표와 끝의 "원"은 떼고, 1원에서 10억 원 사이가 아니면 null입니다.
export function parseAmount(text: string): number | null {
  const digits = text.trim().replace(/원$/, "").replace(/,/g, "").trim();
  if (!/^\d{1,10}$/.test(digits)) return null;
  const amount = Number(digits);
  return amount >= 1 && amount <= 1_000_000_000 ? amount : null;
}

// 고치기 전과 뒤에서 달라진 칸만 고릅니다.
export function changes(before: LedgerLog, after: LedgerLog): { label: string; before: string; after: string }[] {
  const fields: [string, (log: LedgerLog) => string][] = [
    ["날짜", (log) => shortDate(log.occurredOn, true)], ["구분", (log) => kindLabel[log.kind]], ["내용", (log) => log.title],
    ["금액", (log) => won(log.amount)], ["메모", (log) => log.memo || "없음"],
  ];
  return fields.map(([label, read]) => ({ label, before: read(before), after: read(after) })).filter((change) => change.before !== change.after);
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// 해를 고르지 않으면 서버가 한국 시간의 올해로 정합니다.
export function getLedger(year?: number): Promise<Ledger> { return apiRequest(year === undefined ? "/ledger" : `/ledger?year=${year}`); }
export function getLedgerHistory(id: number): Promise<LedgerLog[]> { return apiRequest(`/ledger/${id}/history`); }
export function createLedgerEntry(input: LedgerInput): Promise<LedgerEntry> { return apiRequest("/admin/ledger", json("POST", input)); }
export function updateLedgerEntry(id: number, input: LedgerInput, reason: string, version: number): Promise<LedgerEntry> {
  return apiRequest(`/admin/ledger/${id}`, json("PUT", { ...input, reason, version }));
}
export function deleteLedgerEntry(id: number, reason: string, version: number): Promise<void> {
  return apiRequest(`/admin/ledger/${id}/delete`, json("POST", { reason, version }));
}
