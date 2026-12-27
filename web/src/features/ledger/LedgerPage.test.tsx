import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiRequestError } from "../../lib/api";
import { LedgerPage } from "./LedgerPage";
import type { Ledger, LedgerEntry, LedgerLog } from "./ledger";

const api = vi.hoisted(() => ({
  getLedger: vi.fn(), getLedgerHistory: vi.fn(), createLedgerEntry: vi.fn(), updateLedgerEntry: vi.fn(), deleteLedgerEntry: vi.fn(),
}));
vi.mock("./ledger", async (original) => ({ ...await original<typeof import("./ledger")>(), ...api }));

const entry = (id: number, patch: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id, occurredOn: "2026-04-10", kind: "EXPENSE", title: "악보 인쇄", amount: 45000, memo: "", deleted: false, edited: false, version: 1, ...patch,
});
const dues = entry(1, { occurredOn: "2026-03-02", kind: "INCOME", title: "1학기 회비", amount: 300000 });
const ledger = (patch: Partial<Ledger> = {}): Ledger => ({
  balance: 355000, years: [2026, 2025], year: 2026, income: 300000, expense: 45000, entries: [entry(2), dues], ...patch,
});
const log = (action: LedgerLog["action"], patch: Partial<LedgerLog> = {}): LedgerLog => ({
  action, occurredOn: "2026-04-10", kind: "EXPENSE", title: "악보 인쇄", amount: 45000, memo: "", reason: null, actor: "김총무",
  at: "2026-04-10T03:00:00Z", ...patch,
});
const tableRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((cell) => cell.textContent);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-27T03:00:00Z"));
  Object.values(api).forEach((mock) => mock.mockReset());
  api.getLedger.mockResolvedValue(ledger());
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("지금 잔액과 고른 해의 합계, 내역 표를 보여 준다", async () => {
  api.getLedger.mockResolvedValue(ledger({ entries: [entry(2, { memo: "영수증 https://drive.google.com/file/d/abc" }), dues] }));
  render(<LedgerPage />);
  const table = await screen.findByRole("table", { name: "2026년 회비 내역" });
  expect(screen.getByRole("heading", { level: 1, name: "회비 사용 내역" })).toBeInTheDocument();
  const summary = within(screen.getByRole("region", { name: "회비 요약" }));
  expect(summary.getByText("지금 잔액").nextElementSibling).toHaveTextContent("355,000원");
  expect(summary.getByText("이 해 수입").nextElementSibling).toHaveTextContent("300,000원");
  expect(summary.getByText("이 해 지출").nextElementSibling).toHaveTextContent("45,000원");

  expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["날짜", "내용", "수입", "지출"]);
  const [first, second] = tableRows();
  expect(cells(first)).toEqual(["4. 10.", "", "45,000원"]);
  // 행 머리 칸에는 메모와 링크도 들어 있지만, 금액 칸마다 함께 읽히는 행 이름은 제목뿐입니다.
  expect(within(first).getByRole("rowheader", { name: "악보 인쇄" })).toHaveTextContent("악보 인쇄");
  expect(within(first).getByRole("link", { name: "https://drive.google.com/file/d/abc" })).toHaveAttribute("target", "_blank");
  expect(cells(second)).toEqual(["3. 2.", "300,000원", ""]);
  expect(within(second).getByRole("rowheader")).toHaveTextContent("1학기 회비");
  expect(api.getLedger).toHaveBeenCalledWith(undefined);
});

test("단원 화면에는 쓰고 고치고 지우는 버튼이 없고, 고친 적 없는 줄에는 기록 보기도 없다", async () => {
  render(<LedgerPage />);
  await screen.findByRole("table");
  expect(screen.queryByRole("button", { name: "내역 쓰기" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /고치기|지우기|기록 보기/ })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "← 자료실" })).toHaveAttribute("href", "/resources");
});

test("해를 바꾸면 그 해의 내역을 다시 받는다", async () => {
  api.getLedger.mockImplementation((year?: number) => Promise.resolve(year === 2025
    ? ledger({ year: 2025, income: 100000, expense: 0, entries: [entry(9, { occurredOn: "2025-12-20", kind: "INCOME", title: "이월", amount: 100000 })] })
    : ledger()));
  render(<LedgerPage />);
  await screen.findByRole("table");
  const select = screen.getByLabelText("해");
  expect(select).toHaveValue("2026");
  expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["2026년", "2025년"]);

  fireEvent.change(select, { target: { value: "2025" } });
  expect(await screen.findByRole("table", { name: "2025년 회비 내역" })).toBeInTheDocument();
  expect(api.getLedger).toHaveBeenLastCalledWith(2025);
  expect(screen.getByText("이월")).toBeInTheDocument();
  expect(screen.queryByText("악보 인쇄")).not.toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "회비 요약" })).getByText("이 해 수입").nextElementSibling).toHaveTextContent("100,000원");
});

test("지운 내역은 삭제됨으로 남고, 기록 보기를 누르면 누가 왜 지웠는지 보인다", async () => {
  api.getLedger.mockResolvedValue(ledger({ entries: [entry(2, { title: "잘못 적은 지출", deleted: true }), dues] }));
  api.getLedgerHistory.mockResolvedValue([log("CREATE", { title: "잘못 적은 지출" }),
    log("DELETE", { title: "잘못 적은 지출", reason: "두 번 적었습니다", actor: "위단장", at: "2026-04-12T03:00:00Z" })]);
  render(<LedgerPage />);
  const row = (await screen.findByText("잘못 적은 지출")).closest("tr")!;
  expect(within(row).getByText("삭제됨")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: /기록 보기/ })).toHaveLength(1);
  expect(screen.queryByRole("region", { name: "잘못 적은 지출 기록" })).not.toBeInTheDocument();

  const toggle = within(row).getByRole("button", { name: "잘못 적은 지출 기록 보기" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  const history = within(await screen.findByRole("region", { name: "잘못 적은 지출 기록" }));
  expect(await history.findByText("지움")).toBeInTheDocument();
  expect(history.getByText("이유: 두 번 적었습니다")).toBeInTheDocument();
  expect(history.getByText("2026. 4. 12., 위단장")).toBeInTheDocument();
  expect(history.getByText("적음")).toBeInTheDocument();
  expect(history.getByText("2026. 4. 10., 김총무")).toBeInTheDocument();
  expect(api.getLedgerHistory).toHaveBeenCalledWith(2);

  fireEvent.click(toggle);
  expect(screen.queryByRole("region", { name: "잘못 적은 지출 기록" })).not.toBeInTheDocument();
});

test("고친 내역의 기록은 달라진 칸의 전과 후, 고친 이유를 보여 준다", async () => {
  api.getLedger.mockResolvedValue(ledger({ entries: [entry(2, { title: "악보 인쇄와 제본", amount: 54000, edited: true }), dues] }));
  api.getLedgerHistory.mockResolvedValue([log("CREATE"),
    log("UPDATE", { title: "악보 인쇄와 제본", amount: 54000, reason: "제본비가 빠져 있었습니다", at: "2026-04-11T03:00:00Z" })]);
  render(<LedgerPage />);
  const row = (await screen.findByText("악보 인쇄와 제본")).closest("tr")!;
  expect(within(row).getByText("고침")).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button", { name: "악보 인쇄와 제본 기록 보기" }));
  const history = within(await screen.findByRole("region", { name: "악보 인쇄와 제본 기록" }));
  expect(await history.findByText("금액: 고치기 전 45,000원, 고친 뒤 54,000원")).toBeInTheDocument();
  expect(history.getByText("내용: 고치기 전 악보 인쇄, 고친 뒤 악보 인쇄와 제본")).toBeInTheDocument();
  expect(history.queryByText(/^날짜:/)).not.toBeInTheDocument();
  expect(history.getByText("이유: 제본비가 빠져 있었습니다")).toBeInTheDocument();
});

test("내역이 없는 해에는 표 대신 안내를 보여 준다", async () => {
  api.getLedger.mockResolvedValue(ledger({ balance: 0, income: 0, expense: 0, entries: [] }));
  render(<LedgerPage />);
  expect(await screen.findByText("이 해에 적힌 내역이 없습니다.")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "회비 요약" })).getByText("지금 잔액").nextElementSibling).toHaveTextContent("0원");
});

test("불러오지 못하면 알리고, 다시 시도하면 표를 보여 준다", async () => {
  api.getLedger.mockRejectedValueOnce(new Error("offline"));
  render(<LedgerPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("회비 내역을 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByRole("table")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("총무 화면에서 내역 쓰기로 새 줄을 적으면 목록을 다시 받는다", async () => {
  api.createLedgerEntry.mockResolvedValue(entry(3));
  render(<LedgerPage manage />);
  await screen.findByRole("table");
  expect(screen.getByRole("heading", { level: 1, name: "회비 관리" })).toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  const form = within(screen.getByRole("form", { name: "새 내역" }));
  // 날짜는 한국 시간의 오늘, 구분은 지출이 기본입니다.
  expect(form.getByLabelText("날짜")).toHaveValue("2026-12-27");
  expect(form.getByLabelText("구분")).toHaveValue("EXPENSE");
  expect(form.queryByLabelText("고친 이유")).not.toBeInTheDocument();
  fireEvent.change(form.getByLabelText("날짜"), { target: { value: "2026-12-20" } });
  fireEvent.change(form.getByLabelText("구분"), { target: { value: "INCOME" } });
  fireEvent.change(form.getByLabelText("내용"), { target: { value: " 2학기 회비 " } });
  fireEvent.change(form.getByLabelText("금액"), { target: { value: "삼십만" } });
  expect(form.getByRole("button", { name: "저장" })).toBeDisabled();
  fireEvent.change(form.getByLabelText("금액"), { target: { value: "300,000" } });
  // 자릿수를 틀리지 않게 읽은 금액을 바로 아래에 보여 줍니다.
  expect(form.getByText("300,000원")).toBeInTheDocument();
  fireEvent.change(form.getByLabelText("메모"), { target: { value: "스무 명 납부" } });
  api.getLedger.mockClear();
  fireEvent.click(form.getByRole("button", { name: "저장" }));

  await waitFor(() => expect(api.createLedgerEntry).toHaveBeenCalledWith(
    { occurredOn: "2026-12-20", kind: "INCOME", title: "2학기 회비", amount: 300000, memo: "스무 명 납부" }));
  expect(await screen.findByText("내역을 적었습니다.")).toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(api.getLedger).toHaveBeenCalledTimes(1);
});

test("고칠 때는 이유를 적어야 저장되고, 이유와 함께 보낸다", async () => {
  api.updateLedgerEntry.mockResolvedValue(entry(2));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const form = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  expect(form.getByLabelText("날짜")).toHaveValue("2026-04-10");
  expect(form.getByLabelText("구분")).toHaveValue("EXPENSE");
  expect(form.getByLabelText("내용")).toHaveValue("악보 인쇄");
  expect(form.getByLabelText("금액")).toHaveValue("45000");

  fireEvent.change(form.getByLabelText("금액"), { target: { value: "54000" } });
  expect(form.getByRole("button", { name: "저장" })).toBeDisabled();
  fireEvent.change(form.getByLabelText("고친 이유"), { target: { value: " 제본비가 빠져 있었습니다 " } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.updateLedgerEntry).toHaveBeenCalledWith(2,
    { occurredOn: "2026-04-10", kind: "EXPENSE", title: "악보 인쇄", amount: 54000, memo: "" }, "제본비가 빠져 있었습니다", 1));
  expect(await screen.findByText("내역을 고쳤습니다.")).toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

test("지울 때도 이유를 적고, 지운 뒤 목록을 다시 받는다", async () => {
  api.deleteLedgerEntry.mockResolvedValue(undefined);
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 지우기" }));
  const form = within(screen.getByRole("form", { name: "악보 인쇄 지우기" }));
  expect(form.getByRole("button", { name: "지우기" })).toBeDisabled();
  fireEvent.change(form.getByLabelText("지우는 이유"), { target: { value: "두 번 적었습니다" } });
  api.getLedger.mockClear();
  fireEvent.click(form.getByRole("button", { name: "지우기" }));
  await waitFor(() => expect(api.deleteLedgerEntry).toHaveBeenCalledWith(2, "두 번 적었습니다", 1));
  expect(await screen.findByText("내역을 지웠습니다.")).toBeInTheDocument();
  expect(api.getLedger).toHaveBeenCalledTimes(1);
});

test("취소하면 폼을 닫고 아무것도 보내지 않는다", async () => {
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  fireEvent.click(within(screen.getByRole("form", { name: "악보 인쇄 고치기" })).getByRole("button", { name: "취소" }));
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(api.updateLedgerEntry).not.toHaveBeenCalled();
});

test("서버가 거절하면 그 이유를 보여 주고 폼을 그대로 둔다", async () => {
  api.updateLedgerEntry.mockRejectedValue(new ApiRequestError(400, "LEDGER_ENTRY_UNCHANGED", "바뀐 내용이 없습니다."));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const form = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  fireEvent.change(form.getByLabelText("고친 이유"), { target: { value: "다시 저장" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  expect(await form.findByRole("alert")).toHaveTextContent("바뀐 내용이 없습니다.");
  expect(form.getByRole("button", { name: "저장" })).toBeEnabled();
  expect(form.getByLabelText("고친 이유")).toHaveValue("다시 저장");
  // 저장이 거절되면 잠금이 풀려 다른 줄도 다시 고칠 수 있습니다.
  expect(screen.getByRole("button", { name: "1학기 회비 고치기" })).toBeEnabled();
  expect(screen.getByLabelText("해")).toBeEnabled();
});

// 한 줄의 저장을 기다리는 동안 다른 줄의 폼을 열 수 있으면, 먼저 보낸 저장이 끝나면서 나중에 연 폼을 닫아 쓰던 내용이 사라집니다.
// 해를 바꿔도 폼이 닫히므로 함께 잠급니다. 닫힌 폼의 저장이 실패하면 실패했다는 것도 보이지 않습니다.
test("한 줄의 저장을 기다리는 동안에는 다른 줄의 폼을 열거나 해를 바꿀 수 없다", async () => {
  let finish: (saved: LedgerEntry) => void = () => {};
  api.updateLedgerEntry.mockReturnValue(new Promise<LedgerEntry>((resolve) => { finish = resolve; }));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const form = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  fireEvent.change(form.getByLabelText("금액"), { target: { value: "54000" } });
  fireEvent.change(form.getByLabelText("고친 이유"), { target: { value: "제본비 추가" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.updateLedgerEntry).toHaveBeenCalled());

  expect(screen.getByRole("button", { name: "1학기 회비 고치기" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "1학기 회비 지우기" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "악보 인쇄 지우기" })).toBeDisabled();
  expect(screen.getByLabelText("해")).toBeDisabled();
  expect(screen.getByRole("form", { name: "악보 인쇄 고치기" })).toBeInTheDocument();

  await act(async () => { finish(entry(2, { amount: 54000, edited: true, version: 2 })); });
  expect(await screen.findByText("내역을 고쳤습니다.")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "1학기 회비 고치기" })).toBeEnabled());
  expect(screen.getByLabelText("해")).toBeEnabled();
});

// 폼은 연 순간의 값을 담고 있습니다. 열어 둔 사이 표가 새로 와 그 줄의 판이 올라가도, 폼은 자기가 본 판을 보내야
// 서버가 낡은 값으로 덮어쓰는 것을 막습니다.
test("고치는 폼을 열어 둔 사이 그 줄이 바뀌어도, 폼이 처음 본 판을 보낸다", async () => {
  api.createLedgerEntry.mockResolvedValue(entry(3, { title: "간식", amount: 12000 }));
  api.updateLedgerEntry.mockResolvedValue(entry(2, { memo: "영수증 있음", edited: true, version: 3 }));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const edit = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  fireEvent.change(edit.getByLabelText("메모"), { target: { value: "영수증 있음" } });
  fireEvent.change(edit.getByLabelText("고친 이유"), { target: { value: "메모 추가" } });

  // 새 내역을 저장하면 표를 다시 받습니다. 그사이 다른 사람이 악보 인쇄의 금액을 고쳐 판이 2가 되었습니다.
  api.getLedger.mockResolvedValue(ledger({ entries: [entry(3, { title: "간식", amount: 12000 }), entry(2, { amount: 54000, edited: true, version: 2 }), dues] }));
  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  const add = within(screen.getByRole("form", { name: "새 내역" }));
  fireEvent.change(add.getByLabelText("내용"), { target: { value: "간식" } });
  fireEvent.change(add.getByLabelText("금액"), { target: { value: "12000" } });
  fireEvent.click(add.getByRole("button", { name: "저장" }));
  expect(await screen.findByText("54,000원")).toBeInTheDocument();

  // 폼에는 고치기 전 금액 45000이 그대로 남아 있습니다.
  expect(edit.getByLabelText("금액")).toHaveValue("45000");
  fireEvent.click(edit.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.updateLedgerEntry).toHaveBeenCalledWith(2, expect.objectContaining({ amount: 45000, memo: "영수증 있음" }), "메모 추가", 1));
});

test("지우는 폼을 열어 둔 사이 그 줄이 바뀌어도, 폼이 처음 본 판을 보낸다", async () => {
  api.createLedgerEntry.mockResolvedValue(entry(3, { title: "간식", amount: 12000 }));
  api.deleteLedgerEntry.mockResolvedValue(undefined);
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 지우기" }));
  const remove = within(screen.getByRole("form", { name: "악보 인쇄 지우기" }));
  fireEvent.change(remove.getByLabelText("지우는 이유"), { target: { value: "두 번 적었습니다" } });

  api.getLedger.mockResolvedValue(ledger({ entries: [entry(3, { title: "간식", amount: 12000 }), entry(2, { amount: 54000, edited: true, version: 2 }), dues] }));
  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  const add = within(screen.getByRole("form", { name: "새 내역" }));
  fireEvent.change(add.getByLabelText("내용"), { target: { value: "간식" } });
  fireEvent.change(add.getByLabelText("금액"), { target: { value: "12000" } });
  fireEvent.click(add.getByRole("button", { name: "저장" }));
  expect(await screen.findByText("54,000원")).toBeInTheDocument();

  fireEvent.click(remove.getByRole("button", { name: "지우기" }));
  await waitFor(() => expect(api.deleteLedgerEntry).toHaveBeenCalledWith(2, "두 번 적었습니다", 1));
});

// 저장을 기다리는 사이에 이미 그 해로 옮겨 가 있으면 해는 그대로입니다. 그래도 표를 다시 받아야 합니다.
// 받지 않으면 줄의 버튼이 잠긴 채 남고 방금 적은 줄도 보이지 않습니다.
test("저장을 기다리는 사이 그 해의 표로 옮겨 가 있어도, 저장이 끝나면 표를 다시 받는다", async () => {
  const carried = entry(9, { occurredOn: "2025-12-31", kind: "INCOME", title: "이월", amount: 100000 });
  const added = entry(10, { occurredOn: "2025-11-30", title: "송년회 간식", amount: 20000 });
  let lastYear = [carried];
  api.getLedger.mockImplementation((year?: number) => Promise.resolve(year === 2025
    ? ledger({ year: 2025, income: 100000, expense: 0, entries: lastYear }) : ledger()));
  let finish: (saved: LedgerEntry) => void = () => {};
  api.createLedgerEntry.mockReturnValue(new Promise<LedgerEntry>((resolve) => { finish = resolve; }));
  render(<LedgerPage manage />);
  await screen.findByRole("table", { name: "2026년 회비 내역" });
  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  const form = within(screen.getByRole("form", { name: "새 내역" }));
  fireEvent.change(form.getByLabelText("날짜"), { target: { value: "2025-11-30" } });
  fireEvent.change(form.getByLabelText("내용"), { target: { value: "송년회 간식" } });
  fireEvent.change(form.getByLabelText("금액"), { target: { value: "20000" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.createLedgerEntry).toHaveBeenCalled());

  fireEvent.change(screen.getByLabelText("해"), { target: { value: "2025" } });
  await screen.findByRole("table", { name: "2025년 회비 내역" });
  lastYear = [carried, added];
  await act(async () => { finish(added); });

  expect(await screen.findByRole("rowheader", { name: "송년회 간식" })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "이월 고치기" })).toBeEnabled());
});

test("지운 줄에는 고치기와 지우기가 없다", async () => {
  api.getLedger.mockResolvedValue(ledger({ entries: [entry(2, { title: "잘못 적은 지출", deleted: true }), dues] }));
  render(<LedgerPage manage />);
  const row = (await screen.findByText("잘못 적은 지출")).closest("tr")!;
  expect(within(row).queryByRole("button", { name: /고치기|지우기/ })).not.toBeInTheDocument();
  expect(within(row).getByRole("button", { name: "잘못 적은 지출 기록 보기" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "1학기 회비 고치기" })).toBeInTheDocument();
});

test("다른 해의 날짜로 새 내역을 적으면 그 해의 표로 옮겨 보여 준다", async () => {
  const carried = entry(9, { occurredOn: "2025-12-31", kind: "INCOME", title: "이월", amount: 100000 });
  api.getLedger.mockImplementation((year?: number) => Promise.resolve(year === 2025
    ? ledger({ year: 2025, income: 100000, expense: 0, entries: [carried] }) : ledger()));
  api.createLedgerEntry.mockResolvedValue(carried);
  render(<LedgerPage manage />);
  await screen.findByRole("table", { name: "2026년 회비 내역" });
  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  const form = within(screen.getByRole("form", { name: "새 내역" }));
  fireEvent.change(form.getByLabelText("날짜"), { target: { value: "2025-12-31" } });
  fireEvent.change(form.getByLabelText("구분"), { target: { value: "INCOME" } });
  fireEvent.change(form.getByLabelText("내용"), { target: { value: "이월" } });
  fireEvent.change(form.getByLabelText("금액"), { target: { value: "100000" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));

  // 적은 줄이 보이지 않으면 안 들어간 줄 알고 다시 적게 됩니다.
  expect(await screen.findByRole("table", { name: "2025년 회비 내역" })).toBeInTheDocument();
  expect(screen.getByLabelText("해")).toHaveValue("2025");
  expect(screen.getByText("이월")).toBeInTheDocument();
  expect(screen.getByText("내역을 적었습니다.")).toBeInTheDocument();
});

test("그사이 다른 사람이 바꾼 줄은 폼을 닫고 알린 뒤 목록을 다시 받는다", async () => {
  api.updateLedgerEntry.mockRejectedValue(new ApiRequestError(409, "LEDGER_ENTRY_CHANGED", "그사이 다른 사람이 이 내역을 바꿨습니다. 바뀐 내용을 확인한 뒤 다시 해 주세요."));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const form = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  fireEvent.change(form.getByLabelText("메모"), { target: { value: "영수증 있음" } });
  fireEvent.change(form.getByLabelText("고친 이유"), { target: { value: "메모 추가" } });
  api.getLedger.mockClear();
  api.getLedger.mockResolvedValue(ledger({ entries: [entry(2, { amount: 54000, edited: true, version: 2 }), dues] }));
  fireEvent.click(form.getByRole("button", { name: "저장" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("그사이 다른 사람이 이 내역을 바꿨습니다.");
  // 낡은 값이 담긴 폼을 그대로 두면 다시 눌러 덮어쓰게 됩니다. 닫고 바뀐 표를 보여 줍니다.
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  await waitFor(() => expect(api.getLedger).toHaveBeenCalledTimes(1));
  expect(await screen.findByText("54,000원")).toBeInTheDocument();
});

test("기록 보기를 눌러도 쓰던 폼은 닫히지 않는다", async () => {
  api.getLedger.mockResolvedValue(ledger({ entries: [entry(2), entry(3, { occurredOn: "2026-04-01", title: "간식", edited: true }), dues] }));
  api.getLedgerHistory.mockResolvedValue([log("CREATE", { title: "간식" }), log("UPDATE", { title: "간식", amount: 46000, reason: "금액 정정" })]);
  render(<LedgerPage manage />);
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  fireEvent.change(within(screen.getByRole("form", { name: "새 내역" })).getByLabelText("내용"), { target: { value: "쓰던 내용" } });
  fireEvent.click(screen.getByRole("button", { name: "악보 인쇄 고치기" }));
  fireEvent.change(within(screen.getByRole("form", { name: "악보 인쇄 고치기" })).getByLabelText("고친 이유"), { target: { value: "쓰던 이유" } });

  fireEvent.click(screen.getByRole("button", { name: "간식 기록 보기" }));
  expect(await screen.findByRole("region", { name: "간식 기록" })).toBeInTheDocument();
  expect(within(screen.getByRole("form", { name: "새 내역" })).getByLabelText("내용")).toHaveValue("쓰던 내용");
  expect(within(screen.getByRole("form", { name: "악보 인쇄 고치기" })).getByLabelText("고친 이유")).toHaveValue("쓰던 이유");
});

test("고칠 때 날짜 칸은 같은 해 안으로 묶고, 해가 다르면 지우고 새로 적으라고 안내한다", async () => {
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const form = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  expect(form.getByLabelText("날짜")).toHaveAttribute("min", "2026-01-01");
  expect(form.getByLabelText("날짜")).toHaveAttribute("max", "2026-12-31");
  expect(form.getByText("같은 해 안에서만 고칠 수 있습니다. 해가 다르면 이 내역을 지우고 새로 적어 주세요.")).toBeInTheDocument();
  // 새로 쓸 때는 묶지 않습니다.
  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  expect(within(screen.getByRole("form", { name: "새 내역" })).getByLabelText("날짜")).not.toHaveAttribute("min");
});

test("폼을 닫으면 그 폼을 연 버튼으로 초점이 돌아간다", async () => {
  render(<LedgerPage manage />);
  const edit = await screen.findByRole("button", { name: "악보 인쇄 고치기" });
  fireEvent.click(edit);
  fireEvent.click(within(screen.getByRole("form", { name: "악보 인쇄 고치기" })).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(edit).toHaveFocus());

  const add = screen.getByRole("button", { name: "내역 쓰기" });
  fireEvent.click(add);
  fireEvent.click(within(screen.getByRole("form", { name: "새 내역" })).getByRole("button", { name: "취소" }));
  await waitFor(() => expect(add).toHaveFocus());
});

// 저장하면 표를 다시 받는 동안 줄의 버튼이 잠깁니다. 잠긴 버튼은 초점을 받지 못하므로, 다시 받은 뒤에 돌려줘야 합니다.
test("저장한 뒤에도 초점이 그 줄의 고치기 버튼으로 돌아간다", async () => {
  api.updateLedgerEntry.mockResolvedValue(entry(2, { amount: 54000, edited: true, version: 2 }));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const form = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  fireEvent.change(form.getByLabelText("금액"), { target: { value: "54000" } });
  fireEvent.change(form.getByLabelText("고친 이유"), { target: { value: "제본비 추가" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  expect(await screen.findByText("내역을 고쳤습니다.")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "악보 인쇄 고치기" })).toHaveFocus());
});

// 새 내역 폼과 줄의 폼은 함께 열 수 있습니다. 둘의 저장이 겹치면, 다른 해에 적힌 새 내역이 표를 그 해로 옮기면서
// 저장을 기다리던 줄의 폼이 사라지고, 그 저장이 실패해도 보이지 않습니다. 그래서 한 번에 한 폼만 저장합니다.
test("줄의 저장을 기다리는 동안에는 새 내역을 저장할 수 없다", async () => {
  let fail: (reason: unknown) => void = () => {};
  api.updateLedgerEntry.mockReturnValue(new Promise<LedgerEntry>((_, reject) => { fail = reject; }));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "내역 쓰기" }));
  const add = within(screen.getByRole("form", { name: "새 내역" }));
  fireEvent.change(add.getByLabelText("날짜"), { target: { value: "2025-12-31" } });
  fireEvent.change(add.getByLabelText("내용"), { target: { value: "이월" } });
  fireEvent.change(add.getByLabelText("금액"), { target: { value: "100000" } });
  expect(add.getByRole("button", { name: "저장" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "악보 인쇄 고치기" }));
  const edit = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  fireEvent.change(edit.getByLabelText("금액"), { target: { value: "54000" } });
  fireEvent.change(edit.getByLabelText("고친 이유"), { target: { value: "제본비 추가" } });
  fireEvent.click(edit.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.updateLedgerEntry).toHaveBeenCalled());

  expect(add.getByRole("button", { name: "저장" })).toBeDisabled();
  // 칸에서 Enter를 쳐 버튼 없이 내는 길도 막힙니다.
  fireEvent.submit(screen.getByRole("form", { name: "새 내역" }));
  expect(api.createLedgerEntry).not.toHaveBeenCalled();

  // 줄의 저장이 실패하면 그 폼에 이유가 보이고, 쓰던 새 내역은 그대로 남아 다시 저장할 수 있습니다.
  await act(async () => { fail(new ApiRequestError(400, "LEDGER_ENTRY_UNCHANGED", "바뀐 내용이 없습니다.")); });
  expect(await edit.findByRole("alert")).toHaveTextContent("바뀐 내용이 없습니다.");
  expect(screen.getByRole("table", { name: "2026년 회비 내역" })).toBeInTheDocument();
  expect(add.getByLabelText("내용")).toHaveValue("이월");
  expect(add.getByRole("button", { name: "저장" })).toBeEnabled();
});

test("새 내역의 저장을 기다리는 동안에는 줄의 폼으로 고치거나 지울 수 없다", async () => {
  let finish: (saved: LedgerEntry) => void = () => {};
  api.createLedgerEntry.mockReturnValue(new Promise<LedgerEntry>((resolve) => { finish = resolve; }));
  render(<LedgerPage manage />);
  fireEvent.click(await screen.findByRole("button", { name: "악보 인쇄 고치기" }));
  const edit = within(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  fireEvent.change(edit.getByLabelText("금액"), { target: { value: "54000" } });
  fireEvent.change(edit.getByLabelText("고친 이유"), { target: { value: "제본비 추가" } });
  expect(edit.getByRole("button", { name: "저장" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "내역 쓰기" }));
  const add = within(screen.getByRole("form", { name: "새 내역" }));
  fireEvent.change(add.getByLabelText("내용"), { target: { value: "간식" } });
  fireEvent.change(add.getByLabelText("금액"), { target: { value: "12000" } });
  fireEvent.click(add.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.createLedgerEntry).toHaveBeenCalled());

  expect(edit.getByRole("button", { name: "저장" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "악보 인쇄 고치기" }));
  expect(api.updateLedgerEntry).not.toHaveBeenCalled();
  // 지우는 폼으로 바꿔도 마찬가지입니다.
  fireEvent.click(screen.getByRole("button", { name: "1학기 회비 지우기" }));
  const remove = within(screen.getByRole("form", { name: "1학기 회비 지우기" }));
  fireEvent.change(remove.getByLabelText("지우는 이유"), { target: { value: "두 번 적었습니다" } });
  expect(remove.getByRole("button", { name: "지우기" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "1학기 회비 지우기" }));
  expect(api.deleteLedgerEntry).not.toHaveBeenCalled();

  await act(async () => { finish(entry(3, { title: "간식", amount: 12000 })); });
  expect(await screen.findByText("내역을 적었습니다.")).toBeInTheDocument();
  await waitFor(() => expect(remove.getByRole("button", { name: "지우기" })).toBeEnabled());
  expect(remove.getByLabelText("지우는 이유")).toHaveValue("두 번 적었습니다");
});
