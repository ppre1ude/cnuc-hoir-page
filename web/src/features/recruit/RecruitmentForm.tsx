"use client";

import { BackLink, Button, Feedback, Field, Form, Input, PageHeader, Panel, Section, StatusBadge, Textarea } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ApiRequestError } from "../../lib/api";
import { localInput, openPicker, utcInput } from "../event/eventTime";
import { createRecruitment, deleteRecruitment, updateRecruitment, type AdminRecruitment, type RecruitmentInput } from "./recruit";
import styles from "./Recruit.module.css";

// 새 모집에 채워 두는 개인정보 안내문입니다. 운영진이 합창단 사정에 맞게 고쳐 씁니다.
const defaultPrivacyNotice = [
  "수집 항목: 이름, 연락처, 구글 계정 이메일, 지원서에 적은 내용",
  "수집 목적: 단원 선발과 결과 안내",
  "보관 기간: 결과 안내가 끝날 때까지 보관하고, 그 뒤 운영진이 삭제합니다.",
  "동의하지 않으면 지원서를 낼 수 없습니다.",
].join("\n");
const MAX_QUESTIONS = 20;
const deletePrompt = "이 모집을 삭제하면 되돌릴 수 없습니다. 삭제할까요?";

// 새 모집 만들기와 모집 고치기가 함께 쓰는 폼입니다. 공지처럼 게시 여부는 맨 아래 어느 버튼을 누르는지로 정합니다.
// 지원서가 하나라도 들어온 모집은 질문을 바꿀 수 없습니다. 답을 질문 순서로 저장하기 때문입니다.
export function RecruitmentForm({ recruitment }: { recruitment?: AdminRecruitment }) {
  const router = useRouter();
  const [title, setTitle] = useState(recruitment?.title ?? "");
  const [opensAt, setOpensAt] = useState(recruitment ? localInput(recruitment.opensAt) : "");
  const [closesAt, setClosesAt] = useState(recruitment ? localInput(recruitment.closesAt) : "");
  const [intro, setIntro] = useState(recruitment?.intro ?? "");
  const [questions, setQuestions] = useState<string[]>(recruitment?.questions ?? []);
  const [privacyNotice, setPrivacyNotice] = useState(recruitment?.privacyNotice ?? defaultPrivacyNotice);
  const [firstPassNotice, setFirstPassNotice] = useState(recruitment?.firstPassNotice ?? "");
  const [acceptNotice, setAcceptNotice] = useState(recruitment?.acceptNotice ?? "");
  const [rejectNotice, setRejectNotice] = useState(recruitment?.rejectNotice ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 누른 버튼이 정한 게시 여부. null은 "저장"으로 지금 상태를 유지한다는 뜻입니다.
  const publishRef = useRef<boolean | null>(null);
  const locked = Boolean(recruitment?.locked);
  const back = recruitment ? `/admin/recruitments/${recruitment.id}` : "/admin/recruitments";

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const opens = utcInput(opensAt);
    const closes = utcInput(closesAt);
    if (!opens || !closes) { setError("접수 시작과 마감 시각을 적어 주세요."); return; }
    if (opens >= closes) { setError("접수 마감은 시작보다 뒤여야 합니다."); return; }
    const input: RecruitmentInput = {
      title: title.trim(), opensAt: opens, closesAt: closes, intro, privacyNotice,
      // 비워 둔 질문 칸은 보내지 않습니다.
      questions: questions.map((question) => question.trim()).filter(Boolean),
      firstPassNotice, acceptNotice, rejectNotice, published: publishRef.current ?? Boolean(recruitment?.published),
    };
    setBusy(true);
    setError("");
    try {
      if (recruitment) {
        await updateRecruitment(recruitment.id, input);
        router.push(`${back}?done=saved`);
      } else {
        await createRecruitment(input);
        router.push("/admin/recruitments?done=created");
      }
    } catch (caught) {
      // 성공하면 다른 화면으로 떠나므로 busy를 풀지 않고, 실패했을 때만 다시 누를 수 있게 풉니다.
      setError(caught instanceof ApiRequestError && caught.status === 409 ? caught.message : "모집을 저장하지 못했습니다.");
      setBusy(false);
    }
  }

  async function remove() {
    if (!recruitment || busy || !window.confirm(deletePrompt)) return;
    setBusy(true);
    setError("");
    try {
      await deleteRecruitment(recruitment.id);
      router.push("/admin/recruitments?done=deleted");
    } catch (caught) {
      setError(caught instanceof ApiRequestError && caught.status === 409 ? caught.message : "모집을 삭제하지 못했습니다.");
      setBusy(false);
    }
  }

  const disabled = busy || !title.trim() || !opensAt || !closesAt || !privacyNotice.trim();
  return <section className={ui.page}>
    <BackLink href={back}>{recruitment ? "← 지원서로" : "← 모집 관리로"}</BackLink>
    <PageHeader title={recruitment ? "모집 고치기" : "새 모집 만들기"}
      actions={recruitment && <StatusBadge tone={recruitment.published ? "neutral" : "attention"}>{recruitment.published ? "게시" : "초안"}</StatusBadge>} />
    {/* 한 줄 칸에서 Enter를 치면 브라우저가 첫 저장 버튼을 누른 것으로 봅니다. 질문을 적다가 쓰다 만 모집이 저장되지 않게 막습니다. */}
    <Panel><Form onSubmit={save} noValidate onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault(); }}>
      {/* 저장을 기다리는 동안에는 칸을 잠급니다. 그사이 고친 내용은 저장되지 않은 채 화면이 넘어가면서 사라집니다. */}
      <fieldset className={styles.fields} disabled={busy}>
      <Field id="recruit-title" label="제목" hint="공개 페이지에 그대로 보입니다. 예: 6기 단원 모집">
        <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} required />
      </Field>
      <div className={styles.period}>
        <Field id="recruit-opens" label="접수 시작 (한국 시간)">
          <Input type="datetime-local" value={opensAt} min="2000-01-01T00:00" onClick={(event) => openPicker(event.currentTarget)}
            onChange={(event) => setOpensAt(event.target.value)} required />
        </Field>
        <Field id="recruit-closes" label="접수 마감 (한국 시간)">
          <Input type="datetime-local" value={closesAt} min="2000-01-01T00:00" onClick={(event) => openPicker(event.currentTarget)}
            onChange={(event) => setClosesAt(event.target.value)} required />
        </Field>
      </div>
      <Field id="recruit-intro" label="모집 안내문" hint="로그인하지 않은 사람에게도 보입니다. 줄바꿈은 그대로 보이고, 주소를 적으면 링크가 됩니다.">
        <Textarea value={intro} onChange={(event) => setIntro(event.target.value)} maxLength={5000} rows={6} />
      </Field>

      <Section title="지원서 질문" level={3}
        description={locked ? "지원서가 들어온 뒤에는 질문을 바꿀 수 없습니다." : "이름과 연락처는 늘 받습니다. 그 밖에 물을 것을 적어 주세요. 지원자는 모든 질문에 답해야 낼 수 있습니다."}>
        <div className={styles.questions}>
          {questions.map((question, index) => <div key={index} className={styles.question}>
            <Input aria-label={`질문 ${index + 1}`} value={question} maxLength={300} disabled={locked}
              onChange={(event) => setQuestions((current) => current.map((item, at) => at === index ? event.target.value : item))} />
            {!locked && <Button variant="ghost" size="small" aria-label={`질문 ${index + 1} 지우기`}
              onClick={() => setQuestions((current) => current.filter((_, at) => at !== index))}>지우기</Button>}
          </div>)}
          {!locked && questions.length < MAX_QUESTIONS && <div>
            <Button onClick={() => setQuestions((current) => [...current, ""])}>질문 더하기</Button>
          </div>}
        </div>
      </Section>

      <Field id="recruit-privacy" label="개인정보 수집 안내문" hint="지원자가 이 글을 읽고 동의해야 지원서를 낼 수 있습니다.">
        <Textarea value={privacyNotice} onChange={(event) => setPrivacyNotice(event.target.value)} maxLength={3000} rows={5} required />
      </Field>

      <Section title="결과 안내문" level={3} description="결과를 발표하면 그 상태의 지원자에게 함께 보입니다. 비워 둘 수 있고, 발표 전에 언제든 고칠 수 있습니다.">
        <div className={styles.questions}>
          <Field id="recruit-first-pass" label="1차 합격 안내" hint="예: 면접 날짜와 장소">
            <Textarea value={firstPassNotice} onChange={(event) => setFirstPassNotice(event.target.value)} maxLength={3000} rows={3} />
          </Field>
          <Field id="recruit-accept" label="최종 합격 안내" hint="예: 첫 연습 날짜, 포털 가입 방법">
            <Textarea value={acceptNotice} onChange={(event) => setAcceptNotice(event.target.value)} maxLength={3000} rows={3} />
          </Field>
          <Field id="recruit-reject" label="불합격 안내">
            <Textarea value={rejectNotice} onChange={(event) => setRejectNotice(event.target.value)} maxLength={3000} rows={3} />
          </Field>
        </div>
      </Section>

      {error && <Feedback tone="error">{error}</Feedback>}
      <div className={styles.formActions}>
        {(!recruitment || !recruitment.published) && <>
          <Button variant="secondary" type="submit" disabled={disabled} onClick={() => { publishRef.current = recruitment ? null : false; }}>{recruitment ? "저장" : "초안으로 저장"}</Button>
          <Button variant="primary" type="submit" disabled={disabled} onClick={() => { publishRef.current = true; }}>게시하기</Button>
        </>}
        {recruitment?.published && <>
          <Button variant="primary" type="submit" disabled={disabled} onClick={() => { publishRef.current = null; }}>저장</Button>
          <Button variant="secondary" type="submit" disabled={disabled} onClick={() => { publishRef.current = false; }}>초안으로 내리기</Button>
        </>}
        {recruitment && recruitment.applicationCount === 0 && <Button variant="danger" className={styles.remove} disabled={busy} onClick={remove}>삭제</Button>}
      </div>
      </fieldset>
    </Form></Panel>
  </section>;
}
