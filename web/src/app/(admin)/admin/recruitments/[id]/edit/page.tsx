import type { Metadata } from "next";
import { ActionLink } from "../../../../../../components/ui";
import { PageGate } from "../../../../../../features/auth/PageGate";
import { RecruitmentEdit } from "../../../../../../features/recruit/RecruitmentEdit";
import { RecruitmentFormSkeleton } from "../../../../../../features/recruit/RecruitSkeletons";

export const metadata: Metadata = { title: "모집 고치기" };

export default async function Page({ params }: PageProps<"/admin/recruitments/[id]/edit">) {
  const recruitmentId = Number((await params).id);
  return <main>
    {Number.isSafeInteger(recruitmentId) && recruitmentId > 0
      ? <PageGate skeleton={<RecruitmentFormSkeleton />} permission="MANAGE_RECRUITMENT"><RecruitmentEdit recruitmentId={recruitmentId} /></PageGate>
      : <><p>모집 주소를 확인해 주세요.</p><ActionLink variant="secondary" href="/admin/recruitments">모집 관리로</ActionLink></>}
  </main>;
}
