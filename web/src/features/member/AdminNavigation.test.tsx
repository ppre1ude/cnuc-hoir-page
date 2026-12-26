import { afterEach, expect, test, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { AdminNavigation } from "./AdminNavigation";
import { renderWithSession, sessionFixture } from "../../test/session";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/events" }));

afterEach(cleanup);

test("수석에게는 공지 관리, 일정 관리, 단원 정보 관리만 보입니다", () => {
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "수석",
    permissions: ["MANAGE_EVENTS", "WRITE_MINUTES", "VIEW_MEMBERS", "VIEW_MINUTES"] }));
  expect(screen.getByRole("link", { name: "일정 관리" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "단원 정보 관리" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "가입 승인" })).not.toBeInTheDocument();
});

test("사이트 관리자에게는 모든 메뉴가 보입니다", () => {
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "관리자", admin: true }));
  expect(screen.getByRole("link", { name: "가입 승인" })).toBeInTheDocument();
});

test("운영진에게는 출석 통계 메뉴가 보입니다", () => {
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "수석", permissions: ["MANAGE_EVENTS", "VIEW_MINUTES"] }));
  expect(screen.getByRole("link", { name: "출석 통계" })).toHaveAttribute("href", "/admin/attendance");
});

test("운영진에게는 공지 관리 다음에 FAQ 관리 메뉴가 보입니다", () => {
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "수석", permissions: ["MANAGE_EVENTS", "VIEW_MINUTES"] }));
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["공지 관리", "FAQ 관리", "일정 관리", "출석 통계"]);
  expect(screen.getByRole("link", { name: "FAQ 관리" })).toHaveAttribute("href", "/admin/faqs");
});

test("모집 관리 메뉴는 단장과 부단장에게만 보입니다", () => {
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "부단장", permissions: ["MANAGE_EVENTS", "MANAGE_RECRUITMENT", "VIEW_MINUTES"] }));
  expect(screen.getByRole("link", { name: "모집 관리" })).toHaveAttribute("href", "/admin/recruitments");
  cleanup();
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "수석", permissions: ["MANAGE_EVENTS", "VIEW_MINUTES"] }));
  expect(screen.queryByRole("link", { name: "모집 관리" })).not.toBeInTheDocument();
});

test("회비 관리는 총무와 단장에게만, 비품 관리는 비품 담당에게만 보입니다", () => {
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "총무", permissions: ["MANAGE_EVENTS", "MANAGE_LEDGER", "MANAGE_SUPPLIES", "VIEW_MINUTES"] }));
  expect(screen.getByRole("link", { name: "회비 관리" })).toHaveAttribute("href", "/admin/ledger");
  expect(screen.getByRole("link", { name: "비품 관리" })).toHaveAttribute("href", "/admin/supplies");
  cleanup();
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "비품계", permissions: ["MANAGE_EVENTS", "MANAGE_SUPPLIES", "VIEW_MINUTES"] }));
  expect(screen.queryByRole("link", { name: "회비 관리" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "비품 관리" })).toBeInTheDocument();
  cleanup();
  renderWithSession(<AdminNavigation />, sessionFixture({ name: "수석", permissions: ["MANAGE_EVENTS", "VIEW_MINUTES"] }));
  expect(screen.queryByRole("link", { name: /회비 관리|비품 관리/ })).not.toBeInTheDocument();
});
