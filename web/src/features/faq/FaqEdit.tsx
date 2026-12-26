"use client";

import { ActionLink, Button, Feedback } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { ApiRequestError } from "../../lib/api";
import { getAdminFaq, type AdminFaq } from "./faqs";
import { FaqForm } from "./FaqForm";
import { FaqFormSkeleton } from "./FaqSkeletons";

// 질문 수정 화면의 불러오기 부분입니다. 질문을 받아 폼에 넘깁니다.
export function FaqEdit({ faqId }: { faqId: number }) {
  const [faq, setFaq] = useState<AdminFaq | null>(null);
  const [error, setError] = useState<"" | "missing" | "failed">("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    getAdminFaq(faqId).then((value) => { if (alive) setFaq(value); }).catch((caught: unknown) => {
      if (alive) setError(caught instanceof ApiRequestError && caught.status === 404 ? "missing" : "failed");
    });
    return () => { alive = false; };
  }, [faqId, retry]);

  if (error === "missing") return <section className={ui.page}>
    <Feedback tone="error">질문을 찾을 수 없습니다.</Feedback>
    <div className={ui.actions}><ActionLink variant="secondary" href="/admin/faqs">FAQ 관리로</ActionLink></div>
  </section>;
  if (error === "failed") return <section className={ui.page}>
    <Feedback tone="error">질문을 불러오지 못했습니다.</Feedback>
    <div className={ui.actions}><Button variant="secondary" onClick={() => { setError(""); setRetry((count) => count + 1); }}>다시 시도</Button></div>
  </section>;
  if (!faq) return <FaqFormSkeleton />;
  return <FaqForm key={faq.id} faq={faq} />;
}
