"use client";

import { ActionLink, Button, Callout, Feedback, Linkify, Section, SkeletonRows, StatusBadge } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { ApiRequestError } from "../../lib/api";
import { GoogleButton } from "../auth/GoogleButton";
import { useSlowWait } from "../auth/useSlowWait";
import { SLOW_MESSAGE } from "../auth/WaitingScore";
import { seoulDateTime } from "../event/events";
import { choirChannels } from "../onboarding/choirProfile";
import { ApplicationForm } from "./ApplicationForm";
import { applicationStatusLabel, getCurrentRecruitment, getRecruitMe, loginApplicant, logoutApplicant, recruitStateLabel,
  submitApplication, withdrawApplication, type ApplicationInput, type ApplicationStatus, type MyApplication,
  type PublicRecruitment, type RecruitMe } from "./recruit";
import styles from "./Recruit.module.css";

type View = { recruitment: PublicRecruitment | null; me: RecruitMe | null };

const withdrawPrompt = "지원을 취소하면 낸 지원서가 삭제됩니다. 취소할까요?";
const statusTone = (status: ApplicationStatus) => status === "FIRST_PASSED" || status === "ACCEPTED" ? "positive" : "neutral";

// 입단 지원 페이지입니다. 모집이 없을 때, 예정, 접수 중, 마감을 한 페이지가 상태에 따라 보여 줍니다.
// 지원자는 단원이 아니라서 단원 로그인과 따로, 이 페이지 안에서 구글로 로그인합니다.
export function ApplyPage() {
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([getCurrentRecruitment(), getRecruitMe()])
      .then(([recruitment, me]) => { if (alive) { setView({ recruitment, me }); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [reload]);

  // 서버가 잠들어 있으면 1분쯤 걸립니다. 알림 영역은 하나만 두고 글자만 바꿉니다.
  const slow = useSlowWait(!view && !failed);
  const setMe = (me: RecruitMe | null) => setView((current) => current && { ...current, me });

  // 서버가 알려 준 이유(시도 제한 등)는 그대로 보이고, 그 밖의 실패는 구글 버튼이 자기 문구로 알립니다.
  async function login(credential: string) {
    setError("");
    try {
      await loginApplicant(credential);
      setMe(await getRecruitMe());
    } catch (caught) {
      if (!(caught instanceof ApiRequestError)) throw caught;
      setError(caught.message);
    }
  }

  async function act(action: () => Promise<void>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setDone("");
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : failure);
    } finally {
      setBusy(false);
    }
  }

  // 로그아웃이 되면 내 정보를 다시 묻지 않고 비웁니다. 다시 묻다가 실패하면 앞 사람의 계정과 지원서가 화면에 남습니다.
  const logout = () => act(async () => {
    await logoutApplicant();
    setEditing(false);
    setMe(null);
  }, "로그아웃하지 못했습니다.");

  // recruitmentId는 폼이 보여 준 모집입니다. 그사이 모집이 바뀌었으면 서버가 받지 않습니다.
  const submit = (recruitmentId: number, input: ApplicationInput) => act(async () => {
    const saved = await submitApplication(recruitmentId, input);
    setView((current) => current?.me ? { ...current, me: { ...current.me, application: saved } } : current);
    setDone(editing ? "고친 내용을 저장했습니다." : "지원서를 냈습니다. 마감 전까지 고치거나 취소할 수 있습니다.");
    setEditing(false);
  }, "지원서를 내지 못했습니다. 잠시 후 다시 시도해 주세요.");

  const withdraw = (recruitmentId: number) => {
    if (!window.confirm(withdrawPrompt)) return;
    void act(async () => {
      await withdrawApplication(recruitmentId);
      setView((current) => current?.me ? { ...current, me: { ...current.me, application: null } } : current);
      setDone("지원을 취소했습니다.");
    }, "지원을 취소하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  };

  if (failed) return <Feedback tone="error">모집 안내를 불러오지 못했습니다. <Button variant="secondary" onClick={() => { setFailed(false); setReload((count) => count + 1); }}>다시 시도</Button></Feedback>;
  if (!view) return <>
    <SkeletonRows count={4} label={slow ? SLOW_MESSAGE : "모집 안내를 불러오는 중입니다."} />
    {slow && <p className={ui.muted} aria-hidden="true">{SLOW_MESSAGE}</p>}
  </>;

  // 로그인한 뒤에는 질문이 함께 오는 쪽을 씁니다. 같은 모집입니다.
  const recruitment = view.me?.recruitment ?? view.recruitment;
  if (!recruitment) return <div className={styles.stack}>
    <p>지금은 모집 기간이 아닙니다.</p>
    <div><ActionLink variant="secondary" href={choirChannels.instagram} target="_blank" rel="noopener noreferrer">인스타그램에서 소식 보기 ↗</ActionLink></div>
  </div>;

  const { me } = view;
  const application = me?.application ?? null;
  const opens = seoulDateTime(recruitment.opensAt);
  const period = `${opens} ~ ${seoulDateTime(recruitment.closesAt)}`;

  return <div className={styles.stack}>
    <Section title={recruitment.title} badge={<StatusBadge tone={recruitment.state === "OPEN" ? "positive" : "neutral"}>{recruitStateLabel[recruitment.state]}</StatusBadge>}>
      <dl className={styles.facts}><div><dt>접수 기간</dt><dd>{period}</dd></div></dl>
      {recruitment.intro && <p className={styles.text}><Linkify text={recruitment.intro} /></p>}
    </Section>

    {recruitment.state === "UPCOMING" && <Callout><p>{`접수는 ${opens}에 시작합니다.`}</p></Callout>}

    {recruitment.state !== "UPCOMING" && !me && <Section title={recruitment.state === "OPEN" ? "지원서 쓰기" : "결과 보기"}>
      <div className={styles.login}>
        <p>{recruitment.state === "OPEN" ? "구글 계정으로 로그인하면 지원서를 쓸 수 있습니다. 마감 전까지 고칠 수 있고, 결과도 이 페이지에서 봅니다."
          : "접수가 마감되었습니다. 지원한 구글 계정으로 로그인하면 결과를 볼 수 있습니다."}</p>
        {error && <Feedback tone="error">{error}</Feedback>}
        <GoogleButton onCredential={login} onError={setError} />
      </div>
    </Section>}

    {recruitment.state !== "UPCOMING" && me && <>
      <p className={styles.account}>로그인한 계정 <strong>{me.email}</strong>
        <Button variant="ghost" size="small" disabled={busy} onClick={logout}>로그아웃</Button></p>
      {done && <Feedback>{done}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}

      {recruitment.state === "OPEN" && me.recruitment && (editing || !application) && <ApplicationForm
        key={application ? "edit" : "new"} recruitment={me.recruitment} accountName={me.name} application={application}
        busy={busy} onSubmit={submit} onCancel={application ? () => setEditing(false) : undefined} />}

      {application && !(recruitment.state === "OPEN" && editing) && <MyApplicationView application={application}
        questions={me.recruitment?.questions ?? []} open={recruitment.state === "OPEN"} busy={busy}
        onEdit={() => { setDone(""); setEditing(true); }} onWithdraw={() => withdraw(recruitment.id)} />}

      {recruitment.state === "CLOSED" && !application && <p>이 계정으로 낸 지원서가 없습니다. 다른 구글 계정으로 지원했다면 로그아웃한 뒤 그 계정으로 로그인해 주세요.</p>}
    </>}
  </div>;
}

// 낸 지원서와 지금 상태입니다. 접수 중에는 고치거나 취소할 수 있고, 마감 뒤에는 발표된 결과를 보여 줍니다.
function MyApplicationView({ application, questions, open, busy, onEdit, onWithdraw }: {
  application: MyApplication; questions: string[]; open: boolean; busy: boolean; onEdit: () => void; onWithdraw: () => void;
}) {
  return <Section title="내 지원서" id="my-application"
    badge={<StatusBadge tone={statusTone(application.status)}>{applicationStatusLabel[application.status]}</StatusBadge>}>
    {application.notice && <Callout><p className={styles.text}><Linkify text={application.notice} /></p></Callout>}
    {!open && application.status === "SUBMITTED" && <p>결과는 발표되면 이 페이지에서 볼 수 있습니다.</p>}
    <dl className={styles.facts}>
      <div><dt>이름</dt><dd>{application.name}</dd></div>
      <div><dt>연락처</dt><dd>{application.phone}</dd></div>
      {questions.map((question, index) => <div key={index}><dt>{question}</dt><dd className={styles.text}>{application.answers[index]}</dd></div>)}
    </dl>
    {/* 결과가 발표된 지원서는 접수 중이어도 고치거나 취소하지 못합니다. 서버도 같은 기준으로 막습니다. */}
    {open && application.status === "SUBMITTED" && <div className={ui.actions}>
      <Button disabled={busy} onClick={onEdit}>지원서 고치기</Button>
      <Button variant="danger" disabled={busy} onClick={onWithdraw}>지원 취소</Button>
    </div>}
  </Section>;
}
