import type { NextConfig } from "next";

function apiOrigin() {
  const value = process.env.CHOIR_API_ORIGIN;
  if (!value) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("CHOIR_API_ORIGIN은 HTTPS 출처여야 합니다.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("CHOIR_API_ORIGIN은 경로와 인증 정보가 없는 HTTPS 출처여야 합니다.");
  }
  return url.origin;
}

const origin = apiOrigin();
const nextConfig: NextConfig = {
  async rewrites() {
    return origin ? [{ source: "/api/v1/:path*", destination: `${origin}/api/v1/:path*` }] : [];
  },
  // 알림 서비스 워커는 고치면 바로 새 파일이 나가야 하고, 이 파일 안에서는 우리 사이트의 스크립트만 돌게 합니다.
  async headers() {
    return [{
      source: "/sw.js",
      headers: [
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
      ],
    }];
  },
};

export default nextConfig;
