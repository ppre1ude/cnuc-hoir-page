import type { Metadata } from "next";
import { ActionLink } from "../../../../../components/ui";
import { PageGate } from "../../../../../features/auth/PageGate";
import { FaqEdit } from "../../../../../features/faq/FaqEdit";
import { FaqFormSkeleton } from "../../../../../features/faq/FaqSkeletons";

export const metadata: Metadata = { title: "질문 수정" };

export default async function Page({ params }: PageProps<"/admin/faqs/[id]">) {
  const faqId = Number((await params).id);
  return <main>
    {Number.isSafeInteger(faqId) && faqId > 0
      ? <PageGate skeleton={<FaqFormSkeleton />} permission="MANAGE_EVENTS"><FaqEdit faqId={faqId} /></PageGate>
      : <><p>질문 주소를 확인해 주세요.</p><ActionLink variant="secondary" href="/admin/faqs">FAQ 관리로</ActionLink></>}
  </main>;
}
