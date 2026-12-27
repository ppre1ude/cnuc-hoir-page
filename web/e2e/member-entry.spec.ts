import { randomBytes } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { login, setGoogleAccount } from "./helpers";

// 준비 단계에서 만든 사이트 관리자로 로그인한 새 브라우저를 엽니다.
async function openAdmin(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: process.env.E2E_PORTAL_BASE_URL });
  await setGoogleAccount(context, process.env.E2E_ADMIN_EMAIL!);
  const page = await context.newPage();
  await login(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  return page;
}

test("사전 등록한 단원은 첫 로그인에 바로 들어와 참석 응답을 남긴다", async ({ browser, context, page }) => {
  const email = `listed-${randomBytes(8).toString("hex")}@example.test`;
  const name = "사전 등록 단원";
  const admin = await openAdmin(browser);
  await admin.goto("/admin/members");
  const registration = admin.getByRole("region", { name: "사전 등록", exact: true });
  await registration.getByRole("textbox", { name: "구글 계정 이메일" }).fill(email);
  await registration.getByRole("textbox", { name: "이름 (선택)" }).fill(name);
  await registration.getByRole("button", { name: "사전 등록", exact: true }).click();
  const listed = admin.getByRole("list", { name: "사전 등록된 단원" });
  await expect(listed).toContainText(email);

  // 구글 프로필 이름이 달라도 운영진이 명단에 적은 이름이 단원 이름이 됩니다.
  await setGoogleAccount(context, email, "구글 프로필 이름");
  await login(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "홈", exact: true })).toBeVisible();

  await page.goto(`/events/${process.env.E2E_EVENT_ID}`);
  await expect(page.getByRole("heading", { name: process.env.E2E_EVENT_TITLE!, exact: true })).toBeVisible();
  const rsvp = page.getByRole("group", { name: "참석 응답" });
  await rsvp.getByRole("button", { name: "참석", exact: true }).click();
  // 누르면 서버 응답 전에 먼저 눌린 모습이 되므로, 저장됐다는 안내까지 기다립니다.
  await expect(page.getByRole("status").filter({ hasText: "참석 응답이 저장되었습니다." })).toHaveCount(1);
  await expect(rsvp.getByRole("button", { name: "참석", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/resources");
  await expect(page.getByRole("heading", { name: "자료실", exact: true })).toBeVisible();

  await admin.reload();
  await expect(admin.getByRole("list", { name: "단원 명단" })).toContainText(name);
  // 목록을 다 불러온 뒤에 확인하도록, 없다는 문구가 뜨는 것을 봅니다. 이 묶음에서 사전 등록은 이 한 건뿐입니다.
  await expect(listed).toContainText("사전 등록된 단원이 없습니다.");
  await admin.context().close();
});

test("등록 없이 로그인하면 가입 신청이 되고 승인 뒤에 들어온다", async ({ browser, context, page }) => {
  const email = `applicant-${randomBytes(8).toString("hex")}@example.test`;
  const name = "가입 신청 단원";
  await setGoogleAccount(context, email, "구글 프로필 이름");
  await login(page);
  await expect(page).toHaveURL(/\/application-status$/);
  await expect(page.getByRole("heading", { name: "가입 승인 대기 중입니다" })).toBeVisible();
  await page.getByLabel("이름").fill(name);
  await page.getByLabel("기수").fill("60");
  await page.getByLabel("파트").selectOption({ label: "테너" });
  await page.getByRole("button", { name: "가입 정보 저장" }).click();
  await expect(page.getByRole("status")).toContainText("저장했습니다");

  const admin = await openAdmin(browser);
  await admin.goto("/admin/applications");
  await expect(admin.getByRole("heading", { name: "가입 승인", exact: true })).toBeVisible();
  const applicants = admin.getByRole("list", { name: "신청자 목록" });
  await applicants.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(admin.getByText(email)).toBeVisible();
  await admin.getByRole("button", { name: `${name} 승인` }).click();
  await expect(applicants.getByRole("button", { name: new RegExp(`^${name}`) })).toHaveCount(0);
  await admin.context().close();

  // 승인하면 기존 로그인이 끝나므로 다시 로그인해야 들어옵니다.
  await login(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "홈", exact: true })).toBeVisible();
});
