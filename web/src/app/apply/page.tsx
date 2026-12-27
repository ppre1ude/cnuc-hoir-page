import type { Metadata } from "next";
import { PageHeader } from "../../components/ui";
import { PublicShell } from "../../features/onboarding/PublicShell";
import { ApplyPage } from "../../features/recruit/ApplyPage";
import { paperlogy } from "../fonts/paperlogy";

const description = "전남대학교 합창단 입단 지원서를 내고 결과를 확인하는 페이지입니다.";

export const metadata: Metadata = { title: "입단 지원", description };

// 로그인 없이 열립니다. 모집 안내는 누구나 보고, 지원서와 결과는 이 페이지에서 구글로 로그인한 지원자 본인만 봅니다.
export default function Page() {
  return (
    <PublicShell font={paperlogy.variable} current="apply" reading>
      <PageHeader title="입단 지원" />
      <ApplyPage />
    </PublicShell>
  );
}
