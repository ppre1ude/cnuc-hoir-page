import { createHmac } from "node:crypto";
import { expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";

const googleButton = "Google 계정으로 로그인";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

// 구글이 내주는 ID 토큰과 같은 꼴을 이번 실행의 키로 서명해 만듭니다. 서버는 e2e 프로필에서만 이 서명을 받습니다.
// hd는 구글이 이메일 소유를 보증한다는 표시라, example.test 주소도 사전 등록과 최초 운영진 연결을 탈 수 있습니다.
function credential(email: string, name: string | undefined, nonce: string): string {
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    iss: "https://accounts.google.com", aud: process.env.E2E_GOOGLE_CLIENT_ID, sub: `e2e-${email}`,
    email, email_verified: true, hd: email.slice(email.indexOf("@") + 1), name, nonce, iat: now, exp: now + 300,
  })}`;
  return `${body}.${createHmac("sha256", process.env.CHOIR_E2E_GOOGLE_SIGNING_KEY!).update(body).digest("base64url")}`;
}

/**
 * 이 브라우저의 구글 로그인 버튼이 주어진 구글 계정으로 로그인하게 합니다. 구글 스크립트 자리에 같은 모양의 대역을 내려 줍니다.
 * name은 구글 프로필 이름으로, 처음 로그인하는 가입 신청자의 이름이 됩니다.
 */
export async function setGoogleAccount(context: BrowserContext, email: string, name?: string): Promise<void> {
  await context.exposeFunction("e2eGoogleCredential", (nonce: string) => credential(email, name, nonce));
  await context.route("https://accounts.google.com/gsi/client", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `(() => {
      let options;
      window.google = { accounts: { id: {
        initialize(value) { options = value; },
        renderButton(element) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = ${JSON.stringify(googleButton)};
          button.onclick = async () => options.callback({ credential: await window.e2eGoogleCredential(options.nonce) });
          element.replaceChildren(button);
        },
      } } };
    })();`,
  }));
}

export async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: googleButton }).click();
}

/** 1회용 링크를 열어 구글 계정을 연결합니다. 연결되면 로그인된 채로 넘어갑니다. */
export async function connectGoogle(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "구글 계정 연결" })).toBeVisible();
  await page.getByRole("button", { name: googleButton }).click();
}

export async function csrf(request: APIRequestContext): Promise<string> {
  const response = await request.get("/api/v1/auth/csrf");
  expect(response.ok()).toBe(true);
  return (await response.json() as { token: string }).token;
}
