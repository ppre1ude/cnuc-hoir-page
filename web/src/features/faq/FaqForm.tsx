"use client";

import { BackLink, Button, Feedback, Field, Form, Input, PageHeader, Panel, StatusBadge, Textarea } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createFaq, deleteFaq, updateFaq, type AdminFaq } from "./faqs";
import styles from "./Faq.module.css";

const deletePrompt = "이 질문을 삭제하면 공개 페이지에서도 사라지고 되돌릴 수 없습니다. 삭제할까요?";

// 새 질문 쓰기와 질문 수정이 함께 쓰는 폼입니다. 공지처럼 게시 여부는 맨 아래 어느 버튼을 누르는지로 정합니다.
// 저장하거나 지우면 목록으로 돌아가 결과를 알립니다.
export function FaqForm({ faq }: { faq?: AdminFaq }) {
  const router = useRouter();
  const [question, setQuestion] = useState(faq?.question ?? "");
  const [answer, setAnswer] = useState(faq?.answer ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 누른 버튼이 정한 게시 여부. null은 "저장"으로 지금 상태를 유지한다는 뜻입니다.
  const publishRef = useRef<boolean | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const published = publishRef.current ?? Boolean(faq?.published);
    const input = { question: question.trim(), answer: answer.trim(), published };
    setBusy(true);
    setError("");
    try {
      if (faq) await updateFaq(faq.id, input);
      else await createFaq(input);
      router.push(`/admin/faqs?done=${publishRef.current === null ? "saved" : published ? "published" : "draft"}`);
    } catch {
      // 성공하면 목록으로 떠나므로 busy를 풀지 않고, 실패했을 때만 다시 누를 수 있게 풉니다.
      setError("질문을 저장하지 못했습니다.");
      setBusy(false);
    }
  }

  async function remove() {
    if (!faq || busy || !window.confirm(deletePrompt)) return;
    setBusy(true);
    setError("");
    try {
      await deleteFaq(faq.id);
      router.push("/admin/faqs?done=deleted");
    } catch {
      setError("질문을 삭제하지 못했습니다.");
      setBusy(false);
    }
  }

  const disabled = busy || !question.trim() || !answer.trim();
  return <section className={ui.page}>
    <BackLink href="/admin/faqs">← FAQ 관리로</BackLink>
    <PageHeader title={faq ? "질문 수정" : "새 질문 쓰기"}
      actions={faq && <StatusBadge tone={faq.published ? "neutral" : "attention"}>{faq.published ? "게시" : "초안"}</StatusBadge>} />
    <Panel><Form onSubmit={save} noValidate>
      <Field id="faq-question" label="질문">
        <Input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={200} required />
      </Field>
      <Field id="faq-answer" label="답변" hint="줄바꿈은 그대로 보이고, 주소를 적으면 링크가 됩니다.">
        <Textarea value={answer} onChange={(event) => setAnswer(event.target.value)} maxLength={5000} rows={8} required />
      </Field>
      {error && <Feedback tone="error">{error}</Feedback>}
      <div className={styles.formActions}>
        {(!faq || !faq.published) && <>
          <Button variant="secondary" type="submit" disabled={disabled} onClick={() => { publishRef.current = faq ? null : false; }}>{faq ? "저장" : "초안으로 저장"}</Button>
          <Button variant="primary" type="submit" disabled={disabled} onClick={() => { publishRef.current = true; }}>게시하기</Button>
        </>}
        {faq?.published && <>
          <Button variant="primary" type="submit" disabled={disabled} onClick={() => { publishRef.current = null; }}>저장</Button>
          <Button variant="secondary" type="submit" disabled={disabled} onClick={() => { publishRef.current = false; }}>초안으로 내리기</Button>
        </>}
        {faq && <Button variant="danger" className={styles.remove} disabled={busy} onClick={remove}>삭제</Button>}
      </div>
    </Form></Panel>
  </section>;
}
