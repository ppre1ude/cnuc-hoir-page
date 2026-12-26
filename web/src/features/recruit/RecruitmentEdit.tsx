"use client";

import { ActionLink, Button, Feedback } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { ApiRequestError } from "../../lib/api";
import { getAdminRecruitment, type AdminRecruitment } from "./recruit";
import { RecruitmentForm } from "./RecruitmentForm";
import { RecruitmentFormSkeleton } from "./RecruitSkeletons";

// 모집 고치기 화면의 불러오기 부분입니다. 모집을 받아 폼에 넘깁니다.
export function RecruitmentEdit({ recruitmentId }: { recruitmentId: number }) {
  const [recruitment, setRecruitment] = useState<AdminRecruitment | null>(null);
  const [error, setError] = useState<"" | "missing" | "failed">("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    getAdminRecruitment(recruitmentId).then((value) => { if (alive) setRecruitment(value); }).catch((caught: unknown) => {
      if (alive) setError(caught instanceof ApiRequestError && caught.status === 404 ? "missing" : "failed");
    });
    return () => { alive = false; };
  }, [recruitmentId, retry]);

  if (error === "missing") return <section className={ui.page}>
    <Feedback tone="error">모집을 찾을 수 없습니다.</Feedback>
    <div className={ui.actions}><ActionLink variant="secondary" href="/admin/recruitments">모집 관리로</ActionLink></div>
  </section>;
  if (error === "failed") return <section className={ui.page}>
    <Feedback tone="error">모집을 불러오지 못했습니다.</Feedback>
    <div className={ui.actions}><Button variant="secondary" onClick={() => { setError(""); setRetry((count) => count + 1); }}>다시 시도</Button></div>
  </section>;
  if (!recruitment) return <RecruitmentFormSkeleton />;
  return <RecruitmentForm key={recruitment.id} recruitment={recruitment} />;
}
