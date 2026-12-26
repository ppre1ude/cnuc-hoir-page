import { expect, it } from "vitest";
import { canManageEvent } from "./session";
import { sessionFixture } from "../../test/session";

it("정기연습과 비정기연습은 전체연습 권한으로 등록합니다", () => {
  const vice = sessionFixture({ permissions: ["MANAGE_FULL_REHEARSALS"] });
  expect(canManageEvent(vice, "REGULAR_REHEARSAL", null)).toBe(true);
  expect(canManageEvent(vice, "EXTRA_REHEARSAL", null)).toBe(true);
  expect(canManageEvent(vice, "EVENT", null)).toBe(false);
  expect(canManageEvent(sessionFixture({ permissions: ["MANAGE_EVENTS"] }), "EXTRA_REHEARSAL", null)).toBe(false);
});

it("활동 단원과 사이트 관리자만 회비와 비품 화면을 봅니다", async () => {
  const { isActiveMember } = await import("./session");
  expect(isActiveMember(sessionFixture())).toBe(true);
  expect(isActiveMember(sessionFixture({ memberType: "OB" }))).toBe(false);
  expect(isActiveMember(sessionFixture({ memberType: null, admin: true }))).toBe(true);
  expect(isActiveMember(sessionFixture({ status: "APPROVAL_PENDING" }))).toBe(false);
  expect(isActiveMember(null)).toBe(false);
});
