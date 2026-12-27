import type { Metadata } from "next";
import { Suspense } from "react";
import { PageGate } from "../../../../features/auth/PageGate";
import { FaqManager } from "../../../../features/faq/FaqManager";
import { FaqManagerSkeleton } from "../../../../features/faq/FaqSkeletons";

export const metadata: Metadata = { title: "FAQ 관리" };

// 목록은 ?done=을 읽으므로(useSearchParams) 정적으로 그리는 이 라우트에서는 Suspense로 감쌉니다.
export default function AdminFaqsPage() {
  return <main>
    <PageGate skeleton={<FaqManagerSkeleton />} permission="MANAGE_EVENTS">
      <Suspense fallback={<FaqManagerSkeleton />}><FaqManager /></Suspense>
    </PageGate>
  </main>;
}
