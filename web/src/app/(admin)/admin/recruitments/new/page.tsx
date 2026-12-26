import type { Metadata } from "next";
import { PageGate } from "../../../../../features/auth/PageGate";
import { RecruitmentForm } from "../../../../../features/recruit/RecruitmentForm";
import { RecruitmentFormSkeleton } from "../../../../../features/recruit/RecruitSkeletons";

export const metadata: Metadata = { title: "새 모집 만들기" };

export default function NewRecruitmentPage() {
  return <main>
    <PageGate skeleton={<RecruitmentFormSkeleton />} permission="MANAGE_RECRUITMENT"><RecruitmentForm /></PageGate>
  </main>;
}
