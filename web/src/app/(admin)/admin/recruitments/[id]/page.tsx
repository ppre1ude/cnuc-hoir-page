import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionLink } from "../../../../../components/ui";
import { PageGate } from "../../../../../features/auth/PageGate";
import { RecruitApplications } from "../../../../../features/recruit/RecruitApplications";
import { RecruitApplicationsSkeleton } from "../../../../../features/recruit/RecruitSkeletons";

export const metadata: Metadata = { title: "지원서" };

// 지원서 화면은 ?done=을 읽으므로(useSearchParams) Suspense로 감쌉니다.
export default async function Page({ params }: PageProps<"/admin/recruitments/[id]">) {
  const recruitmentId = Number((await params).id);
  return <main>
    {Number.isSafeInteger(recruitmentId) && recruitmentId > 0
      ? <PageGate skeleton={<RecruitApplicationsSkeleton />} permission="MANAGE_RECRUITMENT">
        <Suspense fallback={<RecruitApplicationsSkeleton />}><RecruitApplications recruitmentId={recruitmentId} /></Suspense>
      </PageGate>
      : <><p>모집 주소를 확인해 주세요.</p><ActionLink variant="secondary" href="/admin/recruitments">모집 관리로</ActionLink></>}
  </main>;
}
