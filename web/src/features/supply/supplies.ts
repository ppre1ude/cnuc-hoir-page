import { apiRequest } from "../../lib/api";

// mine은 보는 사람이 빌린 대여인지입니다.
export type SupplyLoan = { id: number; memberName: string; borrowedAt: string; mine: boolean };
// loans는 아직 반납하지 않은 대여이고, available은 전체 수량에서 그 수를 뺀 값입니다.
export type SupplyItem = { id: number; name: string; note: string; quantity: number; available: number; loans: SupplyLoan[] };
export type SupplyInput = { name: string; note: string; quantity: number };

export function stockLabel(item: Pick<SupplyItem, "quantity" | "available">): string {
  return `남은 수량 ${item.available > 0 ? `${item.available}개` : "없음"}, 전체 ${item.quantity}개`;
}

// 수량 칸에 적은 글자를 읽습니다. 1에서 999 사이의 정수가 아니면 null입니다.
export function parseQuantity(text: string): number | null {
  const digits = text.trim();
  if (!/^\d{1,3}$/.test(digits)) return null;
  const quantity = Number(digits);
  return quantity >= 1 ? quantity : null;
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function getSupplies(): Promise<SupplyItem[]> { return apiRequest("/supplies"); }
export function borrowSupply(id: number): Promise<{ id: number }> { return apiRequest(`/supplies/${id}/loans`, { method: "POST" }); }
// 빌린 본인과 비품 담당만 반납합니다.
export function returnLoan(loanId: number): Promise<void> { return apiRequest(`/supplies/loans/${loanId}/return`, { method: "POST" }); }
export function createSupply(input: SupplyInput): Promise<SupplyItem> { return apiRequest("/admin/supplies", json("POST", input)); }
export function updateSupply(id: number, input: SupplyInput): Promise<SupplyItem> { return apiRequest(`/admin/supplies/${id}`, json("PUT", input)); }
export function deleteSupply(id: number): Promise<void> { return apiRequest(`/admin/supplies/${id}`, { method: "DELETE" }); }
