import { beforeEach, expect, test, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("../../lib/api", async (original) => ({ ...await original<typeof import("../../lib/api")>(), apiRequest: (...args: unknown[]) => apiRequest(...args) }));

import { borrowSupply, createSupply, deleteSupply, getSupplies, parseQuantity, returnLoan, stockLabel, updateSupply } from "./supplies";

beforeEach(() => { apiRequest.mockReset(); apiRequest.mockResolvedValue(undefined); });

test("남은 수량과 전체 수량을 함께 적고, 다 빌려 갔으면 없다고 적는다", () => {
  expect(stockLabel({ quantity: 10, available: 8 })).toBe("남은 수량 8개, 전체 10개");
  expect(stockLabel({ quantity: 1, available: 1 })).toBe("남은 수량 1개, 전체 1개");
  expect(stockLabel({ quantity: 2, available: 0 })).toBe("남은 수량 없음, 전체 2개");
});

test("수량은 1에서 999 사이의 정수만 받는다", () => {
  expect(parseQuantity("10")).toBe(10);
  expect(parseQuantity(" 999 ")).toBe(999);
  for (const bad of ["", "0", "1000", "1.5", "-1", "열 개"]) expect(parseQuantity(bad), bad).toBeNull();
});

test("빌리기와 반납은 단원 주소로, 비품을 더하고 고치고 지우는 일은 운영진 주소로 보낸다", async () => {
  await getSupplies();
  expect(apiRequest).toHaveBeenLastCalledWith("/supplies");
  await borrowSupply(3);
  expect(apiRequest).toHaveBeenLastCalledWith("/supplies/3/loans", { method: "POST" });
  await returnLoan(7);
  expect(apiRequest).toHaveBeenLastCalledWith("/supplies/loans/7/return", { method: "POST" });
  const input = { name: "보면대", note: "캐비닛", quantity: 10 };
  await createSupply(input);
  expect(apiRequest).toHaveBeenLastCalledWith("/admin/supplies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  await updateSupply(3, input);
  expect(apiRequest).toHaveBeenLastCalledWith("/admin/supplies/3", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  await deleteSupply(3);
  expect(apiRequest).toHaveBeenLastCalledWith("/admin/supplies/3", { method: "DELETE" });
});
