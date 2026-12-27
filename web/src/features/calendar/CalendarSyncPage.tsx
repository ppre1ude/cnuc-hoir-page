"use client";

import { ActionLink, BackLink, Button, Feedback, Field, Input, PageHeader, Panel, Section, SkeletonRows } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import { calendarAddress, getCalendarFeed, issueCalendarFeed, webcalAddress } from "./calendarFeed";
import styles from "./CalendarSyncPage.module.css";

const replacePrompt = "새 주소를 받으면 전에 연결한 캘린더에는 일정이 더 들어오지 않습니다. 계속할까요?";

// 단원이 자기 캘린더 앱에 합창단 일정을 연결하는 화면입니다. 주소 하나를 만들어 두고, 기기마다 그 주소로 구독합니다.
export function CalendarSyncPage() {
  // undefined는 아직 받는 중, null은 주소를 만든 적이 없다는 뜻입니다.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 복사한 주소를 들고 있습니다. 새 주소를 받는 사이에 옛 주소를 복사했으면, 새 주소가 보일 때 복사했다는 안내가 남지 않습니다.
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let alive = true;
    getCalendarFeed().then((feed) => { if (alive) setToken(feed.token); })
      .catch(() => { if (alive) setLoadError("캘린더 연결 주소를 불러오지 못했습니다."); });
    return () => { alive = false; };
  }, [retry]);

  async function issue(replace: boolean) {
    if (busy || (replace && !window.confirm(replacePrompt))) return;
    setBusy(true);
    setError("");
    try {
      setToken((await issueCalendarFeed()).token);
    } catch {
      setError(replace ? "새 주소를 받지 못했습니다." : "연결 주소를 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const address = token ? calendarAddress(window.location.origin, token) : "";

  async function copy() {
    setError("");
    try {
      await navigator.clipboard.writeText(address);
      setCopied(address);
    } catch {
      setCopied("");
      setError("주소를 복사하지 못했습니다. 주소 칸을 눌러 직접 복사해 주세요.");
    }
  }

  return <main id="member-content" tabIndex={-1} className={ui.readingPage}>
    <BackLink href="/dashboard">← 홈</BackLink>
    <PageHeader title="캘린더 연결" />
    <p className={ui.muted}>내가 대상인 일정을 휴대폰이나 컴퓨터의 캘린더에서 볼 수 있습니다. 새 일정과 바뀐 시각도 따라오고, 캘린더 앱에 따라 하루쯤 늦게 보일 수 있습니다.</p>
    {loadError && <Feedback tone="error">{loadError} <Button variant="secondary" onClick={() => { setLoadError(""); setRetry((value) => value + 1); }}>다시 시도</Button></Feedback>}
    {token === undefined && !loadError && <SkeletonRows count={3} label="캘린더 연결 주소를 불러오는 중입니다." />}
    {error && <Feedback tone="error">{error}</Feedback>}
    {token === null && <Button variant="primary" size="large" disabled={busy} onClick={() => issue(false)}>연결 주소 만들기</Button>}
    {token && <Panel>
      <Section title="아이폰, 아이패드, 맥" description="버튼을 누르면 기기의 캘린더가 구독할지 묻습니다.">
        <ActionLink href={webcalAddress(address)}>캘린더에 추가</ActionLink>
      </Section>
      <Section title="구글 캘린더" description="구글 캘린더는 컴퓨터에서 주소를 붙여 넣어야 연결됩니다. 한 번 연결하면 휴대폰 앱에도 보입니다.">
        <div className={styles.address}>
          <Field id="calendar-address" label="연결 주소">
            <Input readOnly value={address} onFocus={(event) => event.target.select()} />
          </Field>
          <Button onClick={copy}>주소 복사</Button>
        </div>
        {copied === address && <Feedback>주소를 복사했습니다.</Feedback>}
        <ol className={styles.steps}>
          <li>컴퓨터에서 구글 캘린더를 엽니다.</li>
          <li>왼쪽 &quot;다른 캘린더&quot; 옆의 + 를 누르고 &quot;URL로 추가&quot;를 고릅니다.</li>
          <li>복사한 주소를 붙여 넣고 &quot;캘린더 추가&quot;를 누릅니다.</li>
        </ol>
      </Section>
      <Section title="주소 바꾸기" description="이 주소를 아는 사람은 내 일정을 볼 수 있습니다. 주소가 다른 사람에게 알려졌으면 새 주소를 받으세요.">
        <Button disabled={busy} onClick={() => issue(true)}>새 주소 받기</Button>
      </Section>
    </Panel>}
  </main>;
}
