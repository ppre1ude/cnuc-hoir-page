import type { Metadata } from "next";
import { Suspense } from "react";
import { PageGate } from "../../../../features/auth/PageGate";
import { RecruitmentManager } from "../../../../features/recruit/RecruitmentManager";
import { RecruitmentManagerSkeleton } from "../../../../features/recruit/RecruitSkeletons";

export const metadata: Metadata = { title: "모집 관리" };

// 목록은 ?done=을 읽으므로(useSearchParams) 정적으로 그리는 이 라우트에서는 Suspense로 감쌉니다.
export default function AdminRecruitmentsPage() {
  return <main>
    <PageGate skeleton={<RecruitmentManagerSkeleton />} permission="MANAGE_RECRUITMENT">
      <Suspense fallback={<RecruitmentManagerSkeleton />}><RecruitmentManager /></Suspense>
    </PageGate>
  </main>;
}
