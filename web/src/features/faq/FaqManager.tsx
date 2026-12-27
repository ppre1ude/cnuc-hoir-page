"use client";

import { ActionLink, Button, Feedback, List, PageHeader, Row, SkeletonRows, StatusBadge } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { getAdminFaqs, reorderFaqs, type AdminFaq } from "./faqs";
import styles from "./Faq.module.css";

// 작성 화면이 저장을 마치고 돌아올 때 ?done=으로 알리는 결과입니다.
// 주소에 적힌 값으로 찾으므로 Map을 씁니다. 객체로 찾으면 __proto__ 같은 값에 안내문이 아닌 것이 나와 화면이 깨집니다.
const doneMessages = new Map([
  ["published", "질문을 게시했습니다."], ["draft", "초안으로 저장했습니다."], ["saved", "저장했습니다."], ["deleted", "질문을 삭제했습니다."],
]);

// FAQ 관리의 목록 화면입니다. 질문을 누르면 수정 화면으로 가고, 위로와 아래로 버튼으로 공개 페이지의 순서를 바꿉니다.
export function FaqManager() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [items, setItems] = useState<AdminFaq[] | null>(null);
  const [error, setError] = useState("");
  const [orderError, setOrderError] = useState("");
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [done] = useState(() => doneMessages.get(params.get("done") ?? "") ?? "");

  // 결과 안내는 한 번만 보이면 되므로 주소에서 done을 지웁니다.
  const doneParam = params.get("done");
  useEffect(() => {
    if (doneParam) router.replace(pathname, { scroll: false });
  }, [doneParam, router, pathname]);

  useEffect(() => {
    let alive = true;
    getAdminFaqs().then((value) => { if (alive) { setItems(value); setError(""); } })
      .catch(() => { if (alive) setError("질문 목록을 불러오지 못했습니다."); });
    return () => { alive = false; };
  }, [retry]);

  // 바꾼 순서를 먼저 보여 주고 저장합니다. 저장하지 못하면(그사이 다른 운영진이 더하거나 지운 경우 등) 서버의 순서를 다시 받습니다.
  // 다시 받기 전에 목록을 비웁니다. 다시 받지도 못했을 때 저장되지 않은 순서가 저장된 것처럼 남으면 안 됩니다.
  async function move(index: number, offset: -1 | 1) {
    if (!items || saving) return;
    const next = [...items];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setItems(next);
    setSaving(true);
    setOrderError("");
    try {
      await reorderFaqs(next.map((item) => item.id));
    } catch {
      setOrderError("순서를 바꾸지 못했습니다. 목록을 다시 불러옵니다.");
      setItems(null);
      setRetry((count) => count + 1);
    } finally {
      setSaving(false);
    }
  }

  return <section className={ui.page}>
    <PageHeader title="FAQ 관리" actions={<ActionLink href="/admin/faqs/new">새 질문 쓰기</ActionLink>} />
    <p className={ui.muted}>게시한 질문만 공개 페이지의 자주 묻는 질문에 보입니다. 위로와 아래로 버튼으로 보이는 순서를 바꿉니다.</p>
    {done && <Feedback tone="success">{done}</Feedback>}
    {orderError && <Feedback tone="error">{orderError}</Feedback>}
    {error && <Feedback tone="error">{error} <Button variant="secondary" onClick={() => { setError(""); setItems(null); setRetry((count) => count + 1); }}>다시 시도</Button></Feedback>}
    {!items && !error && <SkeletonRows count={4} label="질문 목록을 불러오는 중입니다." />}
    {items?.length === 0 && <p className={ui.muted}>작성된 질문이 없습니다. 새 질문 쓰기로 첫 질문을 올려 주세요.</p>}
    {items && items.length > 0 && <List as="ul" aria-label="질문 목록">
      {items.map((item, index) => <Row as="li" key={item.id} className={styles.manageRow}>
        <Link href={`/admin/faqs/${item.id}`} className={styles.manageQuestion}>{item.question}</Link>
        <StatusBadge tone={item.published ? "neutral" : "attention"}>{item.published ? "게시" : "초안"}</StatusBadge>
        <span className={styles.order}>
          <Button variant="ghost" size="small" aria-label={`${item.question} 위로`} disabled={saving || index === 0} onClick={() => move(index, -1)}>위로</Button>
          <Button variant="ghost" size="small" aria-label={`${item.question} 아래로`} disabled={saving || index === items.length - 1} onClick={() => move(index, 1)}>아래로</Button>
        </span>
      </Row>)}
    </List>}
  </section>;
}
