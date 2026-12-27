import { beforeEach, expect, test, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("../../lib/api", async (original) => ({ ...await original<typeof import("../../lib/api")>(), apiRequest: (...args: unknown[]) => apiRequest(...args) }));

import { changes, createLedgerEntry, deleteLedgerEntry, getLedger, getLedgerHistory, parseAmount, updateLedgerEntry, won,
  type LedgerLog } from "./ledger";

beforeEach(() => { apiRequest.mockReset(); apiRequest.mockResolvedValue(undefined); });

test("금액은 천 단위 쉼표와 원을 붙여 쓴다", () => {
  expect(won(45000)).toBe("45,000원");
  expect(won(0)).toBe("0원");
  expect(won(-54000)).toBe("-54,000원");
});

test("금액 칸은 쉼표와 원을 떼고 읽고, 1원에서 10억 원 사이의 정수만 받는다", () => {
  expect(parseAmount("45,000")).toBe(45000);
  expect(parseAmount(" 300000원 ")).toBe(300000);
  expect(parseAmount("1,000,000,000")).toBe(1_000_000_000);
  for (const bad of ["", "abc", "12a", "1.5", "0", "-5", "1,000,000,001"]) expect(parseAmount(bad), bad).toBeNull();
});

test("고친 기록에서는 달라진 칸만 전과 후로 고른다", () => {
  const before: LedgerLog = { action: "CREATE", occurredOn: "2026-04-10", kind: "EXPENSE", title: "악보 인쇄", amount: 45000, memo: "",
    reason: null, actor: "김총무", at: "2026-04-10T03:00:00Z" };
  const after: LedgerLog = { ...before, action: "UPDATE", occurredOn: "2026-04-11", kind: "INCOME", amount: 54000, memo: "영수증 있음", reason: "이유" };
  expect(changes(before, after)).toEqual([
    { label: "날짜", before: "2026. 4. 10.", after: "2026. 4. 11." },
    { label: "구분", before: "지출", after: "수입" },
    { label: "금액", before: "45,000원", after: "54,000원" },
    { label: "메모", before: "(비어 있음)", after: "영수증 있음" },
  ]);
  expect(changes(before, { ...before, action: "UPDATE", title: "악보 제본" })).toEqual([{ label: "내용", before: "악보 인쇄", after: "악보 제본" }]);
});

// 보여 주는 글자가 같다고 빼면, 고친 기록에 이유만 있고 바뀐 칸이 없어집니다.
test("빈 메모에 없음이라고 적은 것도 바뀐 칸으로 고른다", () => {
  const before: LedgerLog = { action: "CREATE", occurredOn: "2026-04-10", kind: "EXPENSE", title: "악보 인쇄", amount: 45000, memo: "",
    reason: null, actor: "김총무", at: "2026-04-10T03:00:00Z" };
  expect(changes(before, { ...before, action: "UPDATE", memo: "없음" })).toEqual([{ label: "메모", before: "(비어 있음)", after: "없음" }]);
  expect(changes({ ...before, memo: "없음" }, { ...before, action: "UPDATE", memo: "" })).toEqual([{ label: "메모", before: "없음", after: "(비어 있음)" }]);
});

test("해를 고르지 않으면 올해를 서버가 정하고, 고르면 그 해를 묻는다", async () => {
  await getLedger();
  expect(apiRequest).toHaveBeenLastCalledWith("/ledger");
  await getLedger(2025);
  expect(apiRequest).toHaveBeenLastCalledWith("/ledger?year=2025");
  await getLedgerHistory(7);
  expect(apiRequest).toHaveBeenLastCalledWith("/ledger/7/history");
});

test("고칠 때와 지울 때는 이유와 화면이 본 판을 함께 보낸다", async () => {
  const input = { occurredOn: "2026-04-10", kind: "EXPENSE" as const, title: "악보 인쇄", amount: 45000, memo: "" };
  await createLedgerEntry(input);
  expect(apiRequest).toHaveBeenLastCalledWith("/admin/ledger", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  await updateLedgerEntry(7, input, "제본비 누락", 2);
  expect(apiRequest).toHaveBeenLastCalledWith("/admin/ledger/7", { method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, reason: "제본비 누락", version: 2 }) });
  await deleteLedgerEntry(7, "두 번 적음", 3);
  expect(apiRequest).toHaveBeenLastCalledWith("/admin/ledger/7/delete", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "두 번 적음", version: 3 }) });
});
