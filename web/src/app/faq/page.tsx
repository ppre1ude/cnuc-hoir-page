import type { Metadata } from "next";
import { PageHeader } from "../../components/ui";
import { FaqList } from "../../features/faq/FaqList";
import { PublicShell } from "../../features/onboarding/PublicShell";
import { paperlogy } from "../fonts/paperlogy";

const description = "전남대학교 합창단에 자주 들어오는 질문과 답을 모았습니다.";

export const metadata: Metadata = { title: "자주 묻는 질문", description };

// 로그인 없이 누구나 봅니다. 질문과 답은 운영진이 FAQ 관리에서 씁니다.
export default function FaqPage() {
  return (
    <PublicShell font={paperlogy.variable} current="faq" reading>
      <PageHeader title="자주 묻는 질문" />
      <FaqList />
    </PublicShell>
  );
}
