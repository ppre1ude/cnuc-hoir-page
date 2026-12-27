import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiRequestError } from "../../lib/api";
import { SuppliesPage } from "./SuppliesPage";
import type { SupplyItem } from "./supplies";

const api = vi.hoisted(() => ({
  getSupplies: vi.fn(), borrowSupply: vi.fn(), returnLoan: vi.fn(), createSupply: vi.fn(), updateSupply: vi.fn(), deleteSupply: vi.fn(),
}));
vi.mock("./supplies", async (original) => ({ ...await original<typeof import("./supplies")>(), ...api }));

const items = (): SupplyItem[] => [
  { id: 1, name: "보면대", note: "동아리방 캐비닛 아래 칸", quantity: 10, available: 8, loans: [
    { id: 11, memberName: "한별", borrowedAt: "2026-12-20T03:00:00Z", mine: false },
    { id: 12, memberName: "은솔", borrowedAt: "2026-12-22T03:00:00Z", mine: false },
  ] },
  { id: 2, name: "튜너", note: "", quantity: 1, available: 0, loans: [{ id: 21, memberName: "단원", borrowedAt: "2026-12-25T03:00:00Z", mine: true }] },
  { id: 3, name: "메트로놈", note: "", quantity: 1, available: 0, loans: [{ id: 31, memberName: "도윤", borrowedAt: "2026-12-26T03:00:00Z", mine: false }] },
];
const row = (name: string) => within(screen.getByRole("heading", { level: 2, name }).closest("li")!);

beforeEach(() => {
  Object.values(api).forEach((mock) => mock.mockReset());
  api.getSupplies.mockResolvedValue(items());
  api.borrowSupply.mockResolvedValue({ id: 99 });
  api.returnLoan.mockResolvedValue(undefined);
  api.deleteSupply.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("비품마다 남은 수량과 빌려 간 사람, 내가 할 수 있는 일을 보여 준다", async () => {
  render(<SuppliesPage />);
  expect(await screen.findByRole("heading", { level: 1, name: "비품 대여" })).toBeInTheDocument();
  await screen.findByRole("list", { name: "비품 목록" });

  const stand = row("보면대");
  expect(stand.getByText("동아리방 캐비닛 아래 칸")).toBeInTheDocument();
  expect(stand.getByText("남은 수량 8개, 전체 10개")).toBeInTheDocument();
  expect(within(stand.getByRole("list", { name: "보면대 빌려 간 사람" })).getAllByRole("listitem").map((item) => item.textContent))
    .toEqual(["한별 (12. 20.)", "은솔 (12. 22.)"]);
  expect(stand.getByRole("button", { name: "보면대 빌리기" })).toBeEnabled();

  // 내가 빌린 비품에는 반납이, 남은 것이 없는 비품에는 버튼이 없습니다.
  const tuner = row("튜너");
  expect(tuner.getByText("내가 빌림")).toBeInTheDocument();
  expect(tuner.getByRole("button", { name: "튜너 반납" })).toBeInTheDocument();
  expect(tuner.queryByRole("button", { name: "튜너 빌리기" })).not.toBeInTheDocument();
  const metronome = row("메트로놈");
  expect(metronome.getByText("남은 수량 없음, 전체 1개")).toBeInTheDocument();
  expect(metronome.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "← 자료실" })).toHaveAttribute("href", "/resources");
});

test("단원 화면에는 비품을 더하고 고치고 지우는 버튼과 반납 처리가 없다", async () => {
  render(<SuppliesPage />);
  await screen.findByRole("list", { name: "비품 목록" });
  expect(screen.queryByRole("button", { name: /비품 더하기|고치기|지우기|반납 처리/ })).not.toBeInTheDocument();
});

test("빌리기를 누르면 빌리고 목록을 다시 받는다", async () => {
  render(<SuppliesPage />);
  await screen.findByRole("list", { name: "비품 목록" });
  api.getSupplies.mockClear();
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 빌리기" }));
  await waitFor(() => expect(api.borrowSupply).toHaveBeenCalledWith(1));
  expect(await screen.findByText("빌렸습니다. 제자리에 돌려놓은 뒤 반납을 눌러 주세요.")).toBeInTheDocument();
  expect(api.getSupplies).toHaveBeenCalledTimes(1);
});

test("반납을 누르면 내 대여를 반납한다", async () => {
  render(<SuppliesPage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(row("튜너").getByRole("button", { name: "튜너 반납" }));
  await waitFor(() => expect(api.returnLoan).toHaveBeenCalledWith(21));
  expect(await screen.findByText("반납했습니다.")).toBeInTheDocument();
});

test("서버가 거절하면 그 이유를 보여 주고 목록을 다시 받는다", async () => {
  api.borrowSupply.mockRejectedValue(new ApiRequestError(409, "SUPPLY_UNAVAILABLE", "남은 수량이 없습니다."));
  render(<SuppliesPage />);
  await screen.findByRole("list", { name: "비품 목록" });
  api.getSupplies.mockClear();
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 빌리기" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("남은 수량이 없습니다.");
  await waitFor(() => expect(api.getSupplies).toHaveBeenCalledTimes(1));
});

test("비품이 없으면 안내를 보여 준다", async () => {
  api.getSupplies.mockResolvedValue([]);
  render(<SuppliesPage />);
  expect(await screen.findByText("등록된 비품이 없습니다.")).toBeInTheDocument();
});

test("불러오지 못하면 알리고, 다시 시도하면 목록을 보여 준다", async () => {
  api.getSupplies.mockRejectedValueOnce(new Error("offline"));
  render(<SuppliesPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("비품 목록을 불러오지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByRole("list", { name: "비품 목록" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("비품 관리에서 비품 더하기로 새 비품을 올린다", async () => {
  api.createSupply.mockResolvedValue(items()[0]);
  render(<SuppliesPage manage />);
  expect(await screen.findByRole("heading", { level: 1, name: "비품 관리" })).toBeInTheDocument();
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(screen.getByRole("button", { name: "비품 더하기" }));
  const form = within(screen.getByRole("form", { name: "새 비품" }));
  expect(form.getByRole("button", { name: "저장" })).toBeDisabled();
  fireEvent.change(form.getByLabelText("이름"), { target: { value: " 악보 파일 " } });
  fireEvent.change(form.getByLabelText("수량"), { target: { value: "0" } });
  expect(form.getByRole("button", { name: "저장" })).toBeDisabled();
  fireEvent.change(form.getByLabelText("수량"), { target: { value: "20" } });
  fireEvent.change(form.getByLabelText("메모"), { target: { value: "책장 맨 위 칸" } });
  api.getSupplies.mockClear();
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.createSupply).toHaveBeenCalledWith({ name: "악보 파일", note: "책장 맨 위 칸", quantity: 20 }));
  expect(await screen.findByText("비품을 더했습니다.")).toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(api.getSupplies).toHaveBeenCalledTimes(1);
});

test("비품 관리에서 고치기로 이름과 수량, 메모를 바꾼다", async () => {
  api.updateSupply.mockResolvedValue(items()[0]);
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 고치기" }));
  const form = within(screen.getByRole("form", { name: "보면대 고치기" }));
  expect(form.getByLabelText("이름")).toHaveValue("보면대");
  expect(form.getByLabelText("수량")).toHaveValue(10);
  expect(form.getByLabelText("메모")).toHaveValue("동아리방 캐비닛 아래 칸");
  fireEvent.change(form.getByLabelText("수량"), { target: { value: "12" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.updateSupply).toHaveBeenCalledWith(1, { name: "보면대", note: "동아리방 캐비닛 아래 칸", quantity: 12 }));
  expect(await screen.findByText("비품을 고쳤습니다.")).toBeInTheDocument();
});

test("수량을 빌려 간 수보다 적게 줄이면 서버의 거절 이유를 폼에 보여 준다", async () => {
  api.updateSupply.mockRejectedValue(new ApiRequestError(409, "SUPPLY_QUANTITY_BELOW_LOANS", "빌려 간 수보다 적게 줄일 수 없습니다."));
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 고치기" }));
  const form = within(screen.getByRole("form", { name: "보면대 고치기" }));
  fireEvent.change(form.getByLabelText("수량"), { target: { value: "1" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  expect(await form.findByRole("alert")).toHaveTextContent("빌려 간 수보다 적게 줄일 수 없습니다.");
  expect(form.getByLabelText("수량")).toHaveValue(1);
  // 저장이 거절되면 잠금이 풀려 다른 비품도 다시 고칠 수 있습니다.
  expect(row("튜너").getByRole("button", { name: "튜너 고치기" })).toBeEnabled();
});

// 한 비품의 저장을 기다리는 동안 다른 비품의 고치기를 열 수 있으면, 먼저 보낸 저장이 끝나면서 나중에 연 폼을 닫아 쓰던 내용이 사라집니다.
test("한 비품의 저장을 기다리는 동안에는 다른 비품의 폼을 열 수 없다", async () => {
  let finish: (value: SupplyItem) => void = () => {};
  api.updateSupply.mockReturnValue(new Promise<SupplyItem>((resolve) => { finish = resolve; }));
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 고치기" }));
  const form = within(screen.getByRole("form", { name: "보면대 고치기" }));
  fireEvent.change(form.getByLabelText("수량"), { target: { value: "12" } });
  fireEvent.click(form.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.updateSupply).toHaveBeenCalled());

  expect(row("튜너").getByRole("button", { name: "튜너 고치기" })).toBeDisabled();
  expect(row("튜너").getByRole("button", { name: "튜너 지우기" })).toBeDisabled();
  expect(row("보면대").getByRole("button", { name: "보면대 고치기" })).toBeDisabled();
  expect(screen.getByRole("form", { name: "보면대 고치기" })).toBeInTheDocument();

  await act(async () => { finish(items()[0]); });
  expect(await screen.findByText("비품을 고쳤습니다.")).toBeInTheDocument();
  await waitFor(() => expect(row("튜너").getByRole("button", { name: "튜너 고치기" })).toBeEnabled());
});

test("지우기는 확인을 받은 뒤에만 지운다", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 지우기" }));
  expect(confirm).toHaveBeenCalled();
  expect(api.deleteSupply).not.toHaveBeenCalled();

  confirm.mockReturnValue(true);
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 지우기" }));
  await waitFor(() => expect(api.deleteSupply).toHaveBeenCalledWith(1));
  expect(await screen.findByText("비품을 지웠습니다.")).toBeInTheDocument();
});

test("비품 관리에서는 빌려 간 사람 옆의 반납 처리로 대신 반납하고, 빌리기는 없다", async () => {
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  expect(screen.queryByRole("button", { name: /빌리기/ })).not.toBeInTheDocument();
  fireEvent.click(row("보면대").getByRole("button", { name: "한별 보면대 반납 처리" }));
  await waitFor(() => expect(api.returnLoan).toHaveBeenCalledWith(11));
  expect(await screen.findByText("반납 처리했습니다.")).toBeInTheDocument();
});

test("비품 더하기 폼을 쓰다가 다른 비품의 고치기를 눌러도 입력이 남는다", async () => {
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(screen.getByRole("button", { name: "비품 더하기" }));
  fireEvent.change(within(screen.getByRole("form", { name: "새 비품" })).getByLabelText("이름"), { target: { value: "쓰던 이름" } });
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 고치기" }));
  expect(screen.getByRole("form", { name: "보면대 고치기" })).toBeInTheDocument();
  expect(within(screen.getByRole("form", { name: "새 비품" })).getByLabelText("이름")).toHaveValue("쓰던 이름");
  fireEvent.click(screen.getByRole("button", { name: "비품 더하기" }));
  expect(screen.getByRole("form", { name: "보면대 고치기" })).toBeInTheDocument();
});

// 빌린 직후의 목록은 아직 옛 목록입니다. 그 사이에 한 번 더 누르면 빌려졌는데도 "이미 빌린 비품"이라고 뜹니다.
test("빌린 뒤 목록을 다시 받을 때까지 버튼을 잠근다", async () => {
  render(<SuppliesPage />);
  await screen.findByRole("list", { name: "비품 목록" });
  let arrive: (value: SupplyItem[]) => void = () => {};
  api.getSupplies.mockReturnValue(new Promise<SupplyItem[]>((resolve) => { arrive = resolve; }));
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 빌리기" }));
  expect(await screen.findByText("빌렸습니다. 제자리에 돌려놓은 뒤 반납을 눌러 주세요.")).toBeInTheDocument();
  expect(row("보면대").getByRole("button", { name: "보면대 빌리기" })).toBeDisabled();
  expect(row("튜너").getByRole("button", { name: "튜너 반납" })).toBeDisabled();

  const after = items();
  after[0] = { ...after[0], available: 7, loans: [...after[0].loans, { id: 99, memberName: "단원", borrowedAt: "2026-12-27T03:00:00Z", mine: true }] };
  arrive(after);
  expect(await row("보면대").findByRole("button", { name: "보면대 반납" })).toBeEnabled();
});

test("비품을 고쳐 저장하면 초점이 그 비품의 고치기 버튼으로 돌아간다", async () => {
  api.updateSupply.mockResolvedValue(items()[0]);
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 고치기" }));
  fireEvent.click(within(screen.getByRole("form", { name: "보면대 고치기" })).getByRole("button", { name: "저장" }));
  expect(await screen.findByText("비품을 고쳤습니다.")).toBeInTheDocument();
  await waitFor(() => expect(row("보면대").getByRole("button", { name: "보면대 고치기" })).toHaveFocus());
});

// 새 비품 폼과 고치는 폼은 함께 열 수 있습니다. 둘의 저장이 겹치면, 먼저 끝난 폼이 잠금을 풀어 다른 비품의 고치기를 열 수 있게 되고,
// 나중에 끝난 저장이 그 폼을 닫아 쓰던 내용이 사라집니다. 그래서 한 번에 한 폼만 저장합니다.
test("고치는 폼의 저장을 기다리는 동안에는 새 비품을 저장할 수 없다", async () => {
  let finish: (value: SupplyItem) => void = () => {};
  api.updateSupply.mockReturnValue(new Promise<SupplyItem>((resolve) => { finish = resolve; }));
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(screen.getByRole("button", { name: "비품 더하기" }));
  const add = within(screen.getByRole("form", { name: "새 비품" }));
  fireEvent.change(add.getByLabelText("이름"), { target: { value: "피치파이프" } });
  expect(add.getByRole("button", { name: "저장" })).toBeEnabled();
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 고치기" }));
  const edit = within(screen.getByRole("form", { name: "보면대 고치기" }));
  fireEvent.change(edit.getByLabelText("수량"), { target: { value: "12" } });
  fireEvent.click(edit.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.updateSupply).toHaveBeenCalled());

  expect(add.getByRole("button", { name: "저장" })).toBeDisabled();
  // 칸에서 Enter를 쳐 버튼 없이 내는 길도 막힙니다.
  fireEvent.submit(screen.getByRole("form", { name: "새 비품" }));
  expect(api.createSupply).not.toHaveBeenCalled();
  expect(row("튜너").getByRole("button", { name: "튜너 고치기" })).toBeDisabled();

  await act(async () => { finish(items()[0]); });
  expect(await screen.findByText("비품을 고쳤습니다.")).toBeInTheDocument();
  expect(add.getByLabelText("이름")).toHaveValue("피치파이프");
  await waitFor(() => expect(add.getByRole("button", { name: "저장" })).toBeEnabled());
});

test("새 비품의 저장을 기다리는 동안에는 고치는 폼을 저장할 수 없다", async () => {
  let fail: (reason: unknown) => void = () => {};
  api.createSupply.mockReturnValue(new Promise<SupplyItem>((_, reject) => { fail = reject; }));
  render(<SuppliesPage manage />);
  await screen.findByRole("list", { name: "비품 목록" });
  fireEvent.click(row("보면대").getByRole("button", { name: "보면대 고치기" }));
  const edit = within(screen.getByRole("form", { name: "보면대 고치기" }));
  fireEvent.change(edit.getByLabelText("수량"), { target: { value: "12" } });
  expect(edit.getByRole("button", { name: "저장" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "비품 더하기" }));
  const add = within(screen.getByRole("form", { name: "새 비품" }));
  fireEvent.change(add.getByLabelText("이름"), { target: { value: "피치파이프" } });
  fireEvent.click(add.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(api.createSupply).toHaveBeenCalled());

  expect(edit.getByRole("button", { name: "저장" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "보면대 고치기" }));
  expect(api.updateSupply).not.toHaveBeenCalled();
  expect(row("튜너").getByRole("button", { name: "튜너 고치기" })).toBeDisabled();

  // 새 비품의 저장이 실패해도 고치던 폼은 그대로 남아 다시 저장할 수 있습니다.
  await act(async () => { fail(new ApiRequestError(400, "INVALID_REQUEST", "입력 내용을 확인해 주세요.")); });
  expect(await add.findByRole("alert")).toHaveTextContent("입력 내용을 확인해 주세요.");
  expect(edit.getByLabelText("수량")).toHaveValue(12);
  expect(edit.getByRole("button", { name: "저장" })).toBeEnabled();
  expect(row("튜너").getByRole("button", { name: "튜너 고치기" })).toBeEnabled();
});
