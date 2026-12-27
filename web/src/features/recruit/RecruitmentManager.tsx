"use client";

import { ActionLink, Button, Feedback, List, PageHeader, Row, SkeletonRows, StatusBadge } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { seoulDateTime } from "../event/events";
import { getAdminRecruitments, recruitStateLabel, type AdminRecruitment } from "./recruit";
import styles from "./Recruit.module.css";

// 작성 화면이 저장을 마치고 돌아올 때 ?done=으로 알리는 결과입니다.
// 주소에 적힌 값으로 찾으므로 Map을 씁니다. 객체로 찾으면 __proto__ 같은 값에 안내문이 아닌 것이 나와 화면이 깨집니다.
const doneMessages = new Map([["created", "모집을 만들었습니다."], ["deleted", "모집을 삭제했습니다."]]);

// 모집 관리의 목록 화면입니다. 모집을 누르면 그 모집의 지원서 화면으로 갑니다.
export function RecruitmentManager() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [items, setItems] = useState<AdminRecruitment[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [done] = useState(() => doneMessages.get(params.get("done") ?? "") ?? "");

  // 결과 안내는 한 번만 보이면 되므로 주소에서 done을 지웁니다.
  const doneParam = params.get("done");
  useEffect(() => {
    if (doneParam) router.replace(pathname, { scroll: false });
  }, [doneParam, router, pathname]);

  useEffect(() => {
    let alive = true;
    getAdminRecruitments().then((value) => { if (alive) { setItems(value); setError(false); } })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [retry]);

  return <section className={ui.page}>
    <PageHeader title="모집 관리" actions={<ActionLink href="/admin/recruitments/new">새 모집 만들기</ActionLink>} />
    <p className={ui.muted}>게시한 모집만 공개 페이지의 입단 지원에 보입니다. 게시한 모집이 있는 동안 지원하기 버튼은 구글 폼 대신 포털의 지원 페이지로 갑니다.</p>
    {done && <Feedback>{done}</Feedback>}
    {error && <Feedback tone="error">모집 목록을 불러오지 못했습니다. <Button variant="secondary" onClick={() => { setError(false); setRetry((count) => count + 1); }}>다시 시도</Button></Feedback>}
    {!items && !error && <SkeletonRows count={3} label="모집 목록을 불러오는 중입니다." />}
    {items?.length === 0 && <p className={ui.muted}>만든 모집이 없습니다. 새 모집 만들기로 시작해 주세요.</p>}
    {items && items.length > 0 && <List as="ul" aria-label="모집 목록">
      {items.map((item) => <Row as="li" key={item.id} className={styles.manageRow}>
        <span className={styles.manageMain}>
          <Link href={`/admin/recruitments/${item.id}`} className={styles.manageTitle}>{item.title}</Link>
          <span className={styles.manageMeta}>{`${seoulDateTime(item.opensAt)} ~ ${seoulDateTime(item.closesAt)}`}</span>
        </span>
        <span className={styles.manageBadges}>
          {!item.published && <StatusBadge tone="attention">초안</StatusBadge>}
          <StatusBadge tone={item.state === "OPEN" ? "positive" : "neutral"}>{recruitStateLabel[item.state]}</StatusBadge>
          <span className={styles.manageMeta}>{`지원서 ${item.applicationCount}`}</span>
        </span>
      </Row>)}
    </List>}
  </section>;
}
