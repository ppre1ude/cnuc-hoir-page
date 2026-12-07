import type { MetadataRoute } from "next";

// 홈 화면에 추가하면 주소창 없는 독립 창으로 열립니다. 아이폰은 이렇게 설치해야 알림을 받을 수 있습니다.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "전남대학교 합창단",
    short_name: "전남대 합창단",
    description: "전남대학교 합창단 단원 포털",
    start_url: "/dashboard",
    display: "standalone",
    lang: "ko",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/app-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/app-icon/512", sizes: "512x512", type: "image/png" },
    ],
  };
}
