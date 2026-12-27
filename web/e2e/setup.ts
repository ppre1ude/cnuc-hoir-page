import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { csrf, login, setGoogleAccount } from "./helpers";

export default async function setup(): Promise<void> {
  const browser = await chromium.launch();
  const context = await browser.newContext({ baseURL: process.env.E2E_PORTAL_BASE_URL });
  // 전역 준비에는 테스트 제한 시간이 없어, 화면이 바뀌어 요소를 못 찾으면 끝없이 기다립니다.
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  try {
    await expect.poll(async () => (await context.request.get("/api/v1/auth/csrf")).status(),
      { timeout: 90_000 }).toBe(200);
    const email = `admin-${randomBytes(8).toString("hex")}@example.test`;
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
      path.join(root, "deployment/bootstrap-e2e.ps1"), email], {
      cwd: root, env: process.env, timeout: 180_000, stdio: "pipe",
    });

    // 최초 운영진은 초대한 이메일의 구글 계정으로 처음 로그인하면 바로 연결됩니다.
    await setGoogleAccount(context, email);
    await login(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.reload();
    await expect(page.getByRole("heading", { name: "홈", exact: true })).toBeVisible();
    const cookies = await context.cookies();
    expect(cookies.some((cookie) => cookie.name === "SESSION" && cookie.secure && cookie.httpOnly)).toBe(true);

    // 출석 창은 시작 30분 전부터 열 수 있고 참석 응답은 시작 전까지만 받으므로, 20분 뒤에 시작하는 일정을 둡니다.
    const start = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 20 * 60_000);
    const dateParts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric",
      month: "2-digit", day: "2-digit" }).formatToParts(start);
    const part = (type: string) => dateParts.find((value) => value.type === type)?.value ?? "";
    const eventDate = `${part("year")}-${part("month")}-${part("day")}`;
    expect(eventDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const eventTitle = "비공개 연습";
    const noticeTitle = "단원 공지";
    const eventResponse = await context.request.post("/api/v1/admin/events", {
      headers: { "X-CSRF-TOKEN": await csrf(context.request) },
      data: { title: eventTitle, description: "격리 테스트 일정", startAt: start.toISOString(),
        endAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
        kind: "EVENT", part: null, obEligible: false, publicVisible: false },
    });
    expect(eventResponse.status()).toBe(201);
    const event = await eventResponse.json() as { id: number };
    const noticeResponse = await context.request.post("/api/v1/admin/notices", {
      headers: { "X-CSRF-TOKEN": await csrf(context.request) },
      data: { title: noticeTitle, body: "격리 테스트 공지", published: true },
    });
    expect(noticeResponse.status()).toBe(201);
    const notice = await noticeResponse.json() as { id: number };

    process.env.E2E_ADMIN_EMAIL = email;
    process.env.E2E_EVENT_ID = String(event.id);
    process.env.E2E_EVENT_TITLE = eventTitle;
    process.env.E2E_EVENT_DATE = eventDate;
    process.env.E2E_NOTICE_TITLE = noticeTitle;
    process.env.E2E_NOTICE_ID = String(notice.id);
  } finally {
    await browser.close();
  }
}
