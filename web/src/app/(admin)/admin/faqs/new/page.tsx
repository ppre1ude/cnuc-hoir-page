import type { Metadata } from "next";
import { PageGate } from "../../../../../features/auth/PageGate";
import { FaqForm } from "../../../../../features/faq/FaqForm";
import { FaqFormSkeleton } from "../../../../../features/faq/FaqSkeletons";

export const metadata: Metadata = { title: "새 질문 쓰기" };

export default function NewFaqPage() {
  return <main>
    <PageGate skeleton={<FaqFormSkeleton />} permission="MANAGE_EVENTS"><FaqForm /></PageGate>
  </main>;
}
