"use client";

import { ActionLink, BackLink, Button, Facts, Feedback, List, PageHeader, Panel, RowButton, Section, SkeletonRows, StatusBadge } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ApiRequestError } from "../../lib/api";
import { seoulDateTime } from "../event/events";
import admin from "../member/AdminPages.module.css";
import { applicationStatusLabel, applicationStatuses, decideApplication, deleteApplication, deleteApplications, getAdminRecruitment,
  getRecruitApplications, publishResults, recruitStateLabel, type AdminApplication, type AdminRecruitment, type ApplicationStatus } from "./recruit";
import styles from "./Recruit.module.css";

const publishPrompt = "지금 정해 둔 상태가 지원자에게 보입니다. 발표할까요?";
const deletePrompt = "이 지원서를 삭제하면 되돌릴 수 없습니다. 삭제할까요?";
const deleteAllPrompt = "이 모집의 지원서를 모두 삭제합니다. 되돌릴 수 없습니다. 삭제할까요?";

// 한 모집의 지원서 화면입니다. 왼쪽에서 지원자를 고르면 오른쪽에 지원서가 열립니다.
// 운영진이 정한 상태는 "결과 발표"를 눌러야 지원자에게 보입니다.
export function RecruitApplications({ recruitmentId }: { recruitmentId: number }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [loaded, setLoaded] = useState<{ recruitment: AdminRecruitment; items: AdminApplication[] } | null>(null);
  const [loadError, setLoadError] = useState<"" | "missing" | "failed">("");
  const [reload, setReload] = useState(0);
  // undefined는 아직 고르지 않아 맨 위 지원자를 보이는 상태, null은 좁은 화면에서 목록으로 돌아간 상태입니다.
  const [selected, setSelected] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(() => params.get("done") === "saved" ? "모집을 저장했습니다." : "");

  // 결과 안내는 한 번만 보이면 되므로 주소에서 done을 지웁니다.
  const doneParam = params.get("done");
  useEffect(() => {
    if (doneParam) router.replace(pathname, { scroll: false });
  }, [doneParam, router, pathname]);

  useEffect(() => {
    let alive = true;
    Promise.all([getAdminRecruitment(recruitmentId), getRecruitApplications(recruitmentId)])
      .then(([recruitment, items]) => { if (alive) { setLoaded({ recruitment, items }); setLoadError(""); } })
      .catch((caught: unknown) => { if (alive) setLoadError(caught instanceof ApiRequestError && caught.status === 404 ? "missing" : "failed"); });
    return () => { alive = false; };
  }, [recruitmentId, reload]);

  // action이 false를 돌려주면 스스로 멈춘 것이라 성공 안내를 띄우지 않습니다.
  async function act(action: () => Promise<void | false>, failure: string, success = "") {
    if (busy) return;
    setBusy(true);
    setError("");
    setDone("");
    try {
      if (await action() !== false) setDone(success);
    } catch (caught) {
      setError(caught instanceof ApiRequestError && caught.status === 409 ? caught.message : failure);
    } finally {
      setBusy(false);
    }
  }

  if (loadError === "missing") return <section className={ui.page}>
    <Feedback tone="error">모집을 찾을 수 없습니다.</Feedback>
    <div className={ui.actions}><ActionLink variant="secondary" href="/admin/recruitments">모집 관리로</ActionLink></div>
  </section>;
  if (loadError === "failed") return <section className={ui.page}>
    <Feedback tone="error">지원서를 불러오지 못했습니다.</Feedback>
    <div className={ui.actions}><Button variant="secondary" onClick={() => { setLoadError(""); setReload((count) => count + 1); }}>다시 시도</Button></div>
  </section>;
  if (!loaded) return <section className={ui.page}><SkeletonRows count={5} label="지원서를 불러오는 중입니다." /></section>;

  const { recruitment, items } = loaded;
  // 고른 지원자가 목록에 없으면 첫 지원자를 보입니다.
  const current = selected === null ? null : items.find((item) => item.id === selected) ?? items[0] ?? null;
  const pending = items.some((item) => item.status !== item.publishedStatus);

  // 상태는 누른 자리에서 바로 바꿔 보이고, 서버에 저장하지 못하면 다시 받아 되돌립니다.
  const decide = (item: AdminApplication, status: ApplicationStatus) => act(async () => {
    await decideApplication(recruitmentId, item.id, status).catch((caught: unknown) => { setReload((count) => count + 1); throw caught; });
    setLoaded((value) => value && { ...value, items: value.items.map((other) => other.id === item.id ? { ...other, status } : other) });
  }, "상태를 저장하지 못했습니다.");

  const publish = () => {
    if (!window.confirm(publishPrompt)) return;
    void act(async () => {
      // 발표는 서버에 정해져 있는 상태를 모두 공개합니다. 그사이 다른 운영진이 정한 것이 있으면 내가 보지 못한 상태까지
      // 나가므로, 목록을 다시 받아 화면과 다르면 멈추고 바뀐 목록을 보여 줍니다.
      const fresh = await getRecruitApplications(recruitmentId);
      const same = fresh.length === items.length && fresh.every((item) => items.find((other) => other.id === item.id)?.status === item.status);
      if (!same) {
        setLoaded((value) => value && { ...value, items: fresh });
        setError("그사이 지원서나 상태가 바뀌었습니다. 목록을 다시 확인한 뒤 발표해 주세요.");
        return false;
      }
      await publishResults(recruitmentId);
      setReload((count) => count + 1);
    }, "결과를 발표하지 못했습니다.", "결과를 발표했습니다.");
  };
  const remove = (item: AdminApplication) => {
    if (!window.confirm(deletePrompt)) return;
    void act(async () => { await deleteApplication(recruitmentId, item.id); setSelected(undefined); setReload((count) => count + 1); },
      "지원서를 삭제하지 못했습니다.", "지원서를 삭제했습니다.");
  };
  const removeAll = () => {
    if (!window.confirm(deleteAllPrompt)) return;
    void act(async () => { await deleteApplications(recruitmentId); setSelected(undefined); setReload((count) => count + 1); },
      "지원서를 삭제하지 못했습니다.", "지원서를 모두 삭제했습니다.");
  };

  return <section className={ui.page}>
    <BackLink href="/admin/recruitments">← 모집 관리로</BackLink>
    <PageHeader title={recruitment.title} actions={<>
      {!recruitment.published && <StatusBadge tone="attention">초안</StatusBadge>}
      <StatusBadge tone={recruitment.state === "OPEN" ? "positive" : "neutral"}>{recruitStateLabel[recruitment.state]}</StatusBadge>
      <ActionLink variant="secondary" href={`/admin/recruitments/${recruitment.id}/edit`}>모집 고치기</ActionLink>
    </>} />
    <p className={ui.muted}>{`접수 기간 ${seoulDateTime(recruitment.opensAt)} ~ ${seoulDateTime(recruitment.closesAt)}`}</p>
    {done && <Feedback>{done}</Feedback>}
    {error && <Feedback tone="error">{error}</Feedback>}

    <Section title="지원서" actions={<Button variant="primary" disabled={busy || !pending} onClick={publish}>결과 발표</Button>}
      description="상태를 정해도 결과 발표를 누르기 전에는 지원자에게 보이지 않습니다. 전형이 두 단계면 단계마다 발표합니다.">
      {items.length === 0 && <p className={ui.muted}>아직 들어온 지원서가 없습니다.</p>}
      {items.length > 0 && <div className={admin.workspace} data-view={current ? "detail" : "list"}>
        <div className={admin.roster}>
          <List as="ul" aria-label="지원자 목록">
            {items.map((item) => <li key={item.id}>
              <RowButton aria-current={current?.id === item.id ? "true" : undefined} onClick={() => setSelected(item.id)}>
                <strong>{item.name}</strong>
                <span>{applicationStatusLabel[item.status]}</span>
                {item.status !== item.publishedStatus && <small data-tone="attention">발표 전</small>}
              </RowButton>
            </li>)}
          </List>
        </div>
        <div className={admin.detail}>
          {/* 좁은 화면에서 목록으로 돌아가는 버튼은 패널 밖에 둡니다. 패널 안에 두면 넓은 화면에서 숨겨도 첫 섹션 위에 구분선이 남습니다. */}
          {current && <Button variant="ghost" size="small" className={admin.toList} onClick={() => setSelected(null)}>← 목록으로</Button>}
          {current && <Panel role="region" aria-label="고른 지원서">
            <Section title={current.name} level={3}
              badge={current.status !== current.publishedStatus && <StatusBadge tone="attention">발표 전</StatusBadge>}>
              <Facts items={[
                { label: "이메일", value: current.email },
                { label: "연락처", value: current.phone },
                { label: "낸 시각", value: <time dateTime={current.submittedAt}>{seoulDateTime(current.submittedAt)}</time> },
              ]} />
            </Section>
            <Section title="상태" level={3} description="눌러서 정합니다. 지원자에게는 결과 발표 뒤에 보입니다.">
              <div className={styles.statuses} role="group" aria-label="상태">
                {applicationStatuses.map((status) => <Button key={status} aria-pressed={current.status === status} disabled={busy}
                  onClick={() => { if (current.status !== status) void decide(current, status); }}>{applicationStatusLabel[status]}</Button>)}
              </div>
            </Section>
            <Section title="지원서 내용" level={3}>
              <dl className={styles.facts}>
                {recruitment.questions.map((question, index) => <div key={index}><dt>{question}</dt><dd className={styles.text}>{current.answers[index]}</dd></div>)}
              </dl>
              <div><Button variant="danger" size="small" disabled={busy} onClick={() => remove(current)}>지원서 삭제</Button></div>
            </Section>
          </Panel>}
        </div>
      </div>}
    </Section>

    {recruitment.state === "CLOSED" && items.length > 0 && <Section title="지원서 지우기"
      description="결과 안내가 끝나면 지원서를 지워 주세요. 개인정보 안내문에 적은 보관 기간을 지키기 위해서입니다.">
      <Button variant="danger" disabled={busy} onClick={removeAll}>지원서 모두 삭제</Button>
    </Section>}
  </section>;
}
