import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemberNavigation } from "./MemberNavigation";
import { SessionProvider } from "../auth/SessionProvider";
import { getSession, rememberSession } from "../auth/session";
import { forgetCsrfToken } from "../../lib/api";
import { renderWithSession, sessionFixture } from "../../test/session";

const nav = vi.hoisted(() => ({ pathname: "/dashboard", replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useRouter: () => ({ replace: nav.replace }) }));
vi.mock("../auth/session", async (importOriginal) => ({ ...await importOriginal<typeof import("../auth/session")>(), getSession: vi.fn() }));

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); forgetCsrfToken(); rememberSession(null); nav.pathname = "/dashboard"; });

test("메뉴는 홈, 공지, 내 출석, 자료실 순서이고 일정 상세에서는 홈이 켜집니다", () => {
  renderWithSession(<MemberNavigation />, sessionFixture());
  const names = ["홈", "공지", "내 출석", "자료실"];
  expect(names.map((name) => screen.getByRole("link", { name }).getAttribute("href"))).toEqual(["/dashboard", "/notices", "/attendance", "/resources"]);
  expect(screen.getByRole("link", { name: "홈" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("link", { name: "일정" })).not.toBeInTheDocument();
  cleanup();
  nav.pathname = "/events/12";
  renderWithSession(<MemberNavigation />, sessionFixture());
  expect(screen.getByRole("link", { name: "홈" })).toHaveAttribute("aria-current", "page");
});

test("세션을 기다리는 동안에도 로고와 로그아웃을 보여 줍니다", () => {
  vi.mocked(getSession).mockReturnValue(new Promise(() => undefined));
  render(<SessionProvider><MemberNavigation /></SessionProvider>);
  expect(screen.getByRole("link", { name: "전남대학교 합창단 홈" })).toHaveAttribute("href", "/dashboard");
  expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "운영진" })).not.toBeInTheDocument();
});

test("운영진에게는 이름과 운영진 메뉴를 보여 줍니다", () => {
  renderWithSession(<MemberNavigation />, sessionFixture({ name: "수석", permissions: ["MANAGE_EVENTS", "VIEW_MINUTES"] }));
  expect(screen.getByText("수석")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "운영진" })).toBeInTheDocument();
});

test("회의록 보기만 있는 단원에게는 운영진 메뉴가 없습니다", () => {
  renderWithSession(<MemberNavigation />, sessionFixture({ name: "단원" }));
  expect(screen.getByText("단원")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "운영진" })).not.toBeInTheDocument();
});

test("세션이 이미 끝났어도 로그아웃을 누르면 로그인 화면으로 갑니다", async () => {
  // 세션이 만료됐거나 포털 이용이 중단된 뒤에는 로그아웃 요청이 401을 받습니다.
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => url.endsWith("/auth/csrf")
    ? { ok: true, json: async () => ({ token: "csrf" }) }
    : { ok: false, status: 401, json: async () => ({ code: "UNAUTHENTICATED", message: "로그인이 필요합니다." }) }));
  renderWithSession(<MemberNavigation />, sessionFixture());
  await userEvent.click(screen.getByRole("button", { name: "로그아웃" }));
  await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/login"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
