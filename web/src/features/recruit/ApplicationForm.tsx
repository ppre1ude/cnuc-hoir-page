"use client";

import { Button, Callout, Field, Form, Input, Panel, Textarea } from "../../components/ui";

import { useState, type FormEvent } from "react";
import type { ApplicantRecruitment, ApplicationInput, MyApplication } from "./recruit";
import styles from "./Recruit.module.css";

// 지원서를 쓰거나 고치는 폼입니다. 이름과 연락처는 늘 받고, 나머지 질문은 운영진이 모집마다 적은 것입니다.
// 모든 칸을 채우고 개인정보 수집에 동의해야 낼 수 있습니다. 고칠 때도 다시 동의를 받습니다.
export function ApplicationForm({ recruitment, accountName, application, busy, onSubmit, onCancel }: {
  recruitment: ApplicantRecruitment; accountName: string; application: MyApplication | null; busy: boolean;
  onSubmit: (recruitmentId: number, input: ApplicationInput) => void; onCancel?: () => void;
}) {
  const [name, setName] = useState(application?.name ?? accountName);
  const [phone, setPhone] = useState(application?.phone ?? "");
  const [answers, setAnswers] = useState<string[]>(() => recruitment.questions.map((_, index) => application?.answers[index] ?? ""));
  const [consent, setConsent] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    // 이 폼이 보여 준 모집의 번호와 질문을 함께 보냅니다.
    onSubmit(recruitment.id, { name: name.trim(), phone: phone.trim(), questions: recruitment.questions, answers: answers.map((answer) => answer.trim()), consent });
  }

  const incomplete = !name.trim() || !phone.trim() || answers.some((answer) => !answer.trim()) || !consent;
  return <Panel><Form onSubmit={submit} noValidate>
    <Field id="apply-name" label="이름">
      <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} autoComplete="name" required />
    </Field>
    <Field id="apply-phone" label="연락처" hint="운영진이 연락할 때 씁니다.">
      <Input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={20} autoComplete="tel" required />
    </Field>
    {recruitment.questions.map((question, index) => <Field key={index} id={`apply-answer-${index}`} label={question}>
      <Textarea value={answers[index]} maxLength={2000} rows={5} required
        onChange={(event) => setAnswers((current) => current.map((answer, at) => at === index ? event.target.value : answer))} />
    </Field>)}
    <Callout aria-label="개인정보 수집 안내" className={styles.privacy}>
      <p className={styles.text}>{recruitment.privacyNotice}</p>
    </Callout>
    <label className={styles.check}>
      <Input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
      개인정보 수집과 이용에 동의합니다.
    </label>
    <div className={styles.formActions}>
      <Button variant="primary" size="large" type="submit" disabled={busy || incomplete}>{application ? "고친 내용 저장" : "지원서 내기"}</Button>
      {onCancel && <Button disabled={busy} onClick={onCancel}>돌아가기</Button>}
    </div>
  </Form></Panel>;
}
