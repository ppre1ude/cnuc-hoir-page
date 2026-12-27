"use client";

import { Button, Feedback, Linkify, SkeletonRows } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { useSlowWait } from "../auth/useSlowWait";
import { SLOW_MESSAGE } from "../auth/WaitingScore";
import { getPublicFaqs, type Faq } from "./faqs";
import styles from "./Faq.module.css";

// 공개 "자주 묻는 질문" 목록입니다. 질문을 누르면 답이 펼쳐집니다(브라우저 기본 details).
export function FaqList() {
  const [items, setItems] = useState<Faq[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    getPublicFaqs().then((value) => { if (alive) { setItems(value); setError(false); } })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [retry]);

  // 서버가 잠들어 있으면 1분쯤 걸립니다. 알림 영역은 하나만 두고 글자만 바꿔야 화면 읽기 프로그램이 안내를 놓치지 않습니다.
  const slow = useSlowWait(!items && !error);

  if (error) return <Feedback tone="error">질문을 불러오지 못했습니다. <Button variant="secondary" onClick={() => { setError(false); setRetry((count) => count + 1); }}>다시 시도</Button></Feedback>;
  if (!items) return <>
    <SkeletonRows count={4} label={slow ? SLOW_MESSAGE : "질문을 불러오는 중입니다."} />
    {slow && <p className={ui.muted} aria-hidden="true">{SLOW_MESSAGE}</p>}
  </>;
  if (items.length === 0) return <p className={ui.muted}>등록된 질문이 없습니다.</p>;
  return <div className={styles.list}>
    {items.map((item) => <details key={item.id} className={styles.item}>
      <summary>{item.question}</summary>
      <p className={styles.answer}><Linkify text={item.answer} /></p>
    </details>)}
  </div>;
}
