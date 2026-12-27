import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { connectGoogle, login, setGoogleAccount } from "./helpers";

test("운영진 초대부터 출석 정정 반영까지 실제 서비스 흐름", async ({ browser, context, page }, testInfo) => {
  const browserErrors: string[] = [];
  const watch = (target: Page) => {
    target.on("pageerror", (error) => browserErrors.push(error.message));
    target.on("console", (message) => { if (message.type() === "error") browserErrors.push(message.text()); });
  };
  watch(page);
  const email = `member-${randomBytes(8).toString("hex")}@example.test`;
  const name = "검증 단원";
  const eventId = Number(process.env.E2E_EVENT_ID);
  const eventTitle = process.env.E2E_EVENT_TITLE!;
  const [eventYear, eventMonth, eventDay] = process.env.E2E_EVENT_DATE!.split("-");

  const adminContext = await browser.newContext({ baseURL: process.env.E2E_PORTAL_BASE_URL });
  const adminPage = await adminContext.newPage();
  watch(adminPage);
  try {
    await setGoogleAccount(adminContext, process.env.E2E_ADMIN_EMAIL!);
    await login(adminPage);
    await expect(adminPage).toHaveURL(/\/dashboard$/);
    await adminPage.goto("/admin/members");
    await expect(adminPage.getByRole("navigation", { name: "운영진 메뉴" }))
      .toContainText("단원 정보 관리");
    await adminPage.getByText("Gmail이 아닌 경우: 1회용 링크로 초대").click();
    const invitation = adminPage.getByRole("form", { name: "1회용 링크로 초대" });
    await invitation.getByLabel("이름").fill(name);
    await invitation.getByLabel("구글 계정 이메일").fill(email);
    await invitation.getByRole("button", { name: "1회용 링크 발급" }).click();
    const invitationLink = await adminPage.getByLabel("구글 계정 연결 링크").inputValue();
    await setGoogleAccount(context, email);
    await connectGoogle(page, invitationLink);
    await expect(page).toHaveURL(/\/dashboard$/);

    await adminPage.goto("/admin/notices");
    await adminPage.getByRole("link", { name: "새 공지 작성" }).click();
    await adminPage.getByLabel("제목").fill("연습 참여 조사");
    await adminPage.getByLabel("본문").fill("이번 주 연습 참여 여부를 선택해 주세요.");
    await adminPage.getByRole("group", { name: "투표" }).getByRole("button", { name: "참석 / 불참" }).click();
    await adminPage.getByLabel("질문").fill("연습에 참석하시나요?");
    const deadlineParts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric",
      month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(Date.now() + 86_400_000));
    const deadlinePart = (type: string) => deadlineParts.find((value) => value.type === type)?.value ?? "";
    await adminPage.getByLabel("마감 시각 (한국 시간)").fill(
      `${deadlinePart("year")}-${deadlinePart("month")}-${deadlinePart("day")}T${deadlinePart("hour")}:${deadlinePart("minute")}`);
    await adminPage.getByRole("button", { name: "게시하기" }).click();
    await expect(adminPage.getByRole("status").filter({ hasText: "공지를 게시했습니다." })).toBeVisible();

    await adminPage.goto(`/admin/events/${eventId}/attendance`);
    await adminPage.getByRole("button", { name: "출석 받기" }).click();
    const code = await adminPage.getByRole("region", { name: "출석 창" }).locator("strong").innerText();
    expect(code).toMatch(/^\d{4}$/);

    await login(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/notices");
    await page.getByRole("button", { name: "연습 참여 조사" }).click();
    // 선택은 서버 응답 전에 먼저 그려지고 저장 중에는 선택지를 바꿀 수 없어, 저장됐다는 안내를 기다린 뒤 넘어갑니다.
    const pollSaved = page.getByRole("status").filter({ hasText: "투표가 저장되었습니다." });
    await page.getByRole("radio", { name: /^참석/ }).check();
    await page.getByRole("button", { name: "투표하기" }).click();
    await expect(pollSaved).toHaveCount(1);
    await expect(page.getByText("내 선택: 참석")).toBeVisible();
    await page.getByRole("radio", { name: /^불참/ }).check();
    await page.getByRole("button", { name: "선택 변경" }).click();
    await expect(pollSaved).toHaveCount(1);
    await expect(page.getByText("내 선택: 불참")).toBeVisible();
    await adminPage.goto("/admin/notices");
    await adminPage.getByRole("link", { name: /연습 참여 조사/ }).click();
    await expect(adminPage.getByRole("region", { name: "투표 결과" })).toContainText(name);
    await expect(adminPage.getByRole("region", { name: "투표 결과" })).toContainText("불참 1명");

    await page.goto("/dashboard");
    const calendar = page.getByRole("region", { name: "일정 달력" });
    const targetMonth = `${eventYear}년 ${eventMonth}월`;
    const currentMonth = await calendar.locator("h2").innerText();
    if (currentMonth !== targetMonth) {
      const match = currentMonth.match(/^(\d+)년 (\d+)월$/);
      expect(match).not.toBeNull();
      const shown = Number(match![1]) * 12 + Number(match![2]);
      const target = Number(eventYear) * 12 + Number(eventMonth);
      expect(Math.abs(shown - target)).toBe(1);
      const direction = shown < target ? "다음 달" : "이전 달";
      await calendar.getByRole("button", { name: direction }).click();
      await expect(calendar.locator("h2")).toHaveText(targetMonth);
    }
    await calendar.getByRole("button", { name: new RegExp(`^${targetMonth} ${Number(eventDay)}일`) }).click();
    await calendar.getByRole("button", { name: eventTitle, exact: true }).click();
    const detail = page.getByRole("region", { name: "선택한 일정" });
    await expect(detail.getByRole("heading", { name: eventTitle })).toBeVisible();
    await detail.getByRole("link", { name: "현장 출석하기" }).click();
    await page.getByLabel("운영진이 알려준 출석 코드").fill(code);
    await page.getByRole("button", { name: "출석하기" }).click();
    await expect(page.getByRole("region", { name: "현장 출석" })).toContainText("출석이 완료되었습니다");
    await page.goto("/attendance");
    await expect(page.getByRole("listitem").filter({ hasText: eventTitle })).toContainText("출석 완료");

    await adminPage.goto(`/admin/events/${eventId}/attendance`);
    // 단원별 상태는 왼쪽 목록에서 단원을 고르면 오른쪽 상세에 기록과 정정 칸이 나옵니다.
    const roster = adminPage.getByRole("region", { name: "단원별 상태" });
    await roster.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    const row = roster.getByRole("region", { name: new RegExp(`^${name}`) });
    await expect(row).toContainText("출석 완료");
    await row.getByLabel(`${name} 정정 이유`).fill("현장 기록 확인");
    await row.getByRole("button", { name: `${name} 미출석으로 정정` }).click();
    await expect(row.getByText("미출석", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: eventTitle })).toContainText("미출석");

    const mobile = await browser.newContext({ baseURL: process.env.E2E_PORTAL_BASE_URL, viewport: { width: 390, height: 844 } });
    const mobilePage = await mobile.newPage();
    watch(mobilePage);
    try {
      await setGoogleAccount(mobile, email);
      await login(mobilePage);
      await expect(mobilePage).toHaveURL(/\/dashboard$/);
      await expect(mobilePage.getByRole("region", { name: "선택한 일정" })).toBeVisible();
      await expect(mobilePage.getByRole("region", { name: "최근 공지" }))
        .toContainText(process.env.E2E_NOTICE_TITLE!);
      await expect(mobilePage.getByRole("region", { name: "내 출석 요약" }))
        .toContainText(eventTitle);
      await expect(mobilePage.getByRole("region", { name: "내 출석 요약" }))
        .toContainText("미출석");
      const metrics = await mobilePage.evaluate(() => {
        const names = ["일정 달력", "선택한 일정", "최근 공지", "내 출석 요약"];
        const tops = names.map((name) => document.querySelector(`[aria-label="${name}"]`)?.getBoundingClientRect().top ?? -1);
        return { viewport: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, tops };
      });
      expect(metrics.viewport).toBe(390);
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewport);
      expect(metrics.tops.every((top) => top >= 0)).toBe(true);
      expect(metrics.tops).toEqual([...metrics.tops].sort((a, b) => a - b));
      await mobilePage.screenshot({ path: testInfo.outputPath("dashboard-mobile.png"), fullPage: true });
    } finally {
      await mobile.close();
    }

    await adminPage.setViewportSize({ width: 390, height: 844 });
    for (const [route, heading] of [
      ["/admin/members", "단원 정보 관리"],
      ["/admin/notices", "공지 관리"],
      ["/admin/events", "일정 관리"],
      [`/admin/events/${eventId}/attendance`, `${eventTitle} 출석 관리`],
    ]) {
      await adminPage.goto(route);
      await expect(adminPage.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      expect(await adminPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }
    await adminPage.screenshot({ path: testInfo.outputPath("admin-attendance-mobile.png"), fullPage: true });
  } finally {
    await adminContext.close();
  }
  expect(browserErrors).toEqual([]);
});
