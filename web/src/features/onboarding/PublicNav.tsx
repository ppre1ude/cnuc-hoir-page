"use client";

import { useEffect, useState } from "react";
import { ActionLink, Button } from "../../components/ui";
import { getPublicFaqs } from "../faq/faqs";
import { useApplyLink } from "../recruit/useApplyLink";
import styles from "./PublicNav.module.css";

/** 공개 메인과 공개 페이지 머리글의 링크 묶음. 데스크톱은 한 줄로 펼치고, 휴대폰은 메뉴 버튼으로 여는 popover입니다. */
export function PublicNav({ current }: { current?: "stage" | "faq" | "apply" }) {
  // 지원 페이지 안에서는 확인을 기다리지 않고 지원 페이지를 가리킵니다.
  const link = useApplyLink();
  const apply = current === "apply" ? { href: "/apply", external: false } : link;
  // FAQ 링크는 게시된 질문이 있을 때만 둡니다. 질문이 없는데 링크가 있으면 눌러서 빈 페이지를 보게 됩니다.
  const [hasFaq, setHasFaq] = useState(false);
  useEffect(() => {
    let alive = true;
    getPublicFaqs().then((items) => { if (alive) setHasFaq(items.length > 0); }).catch(() => {
      // 받지 못하면 링크 없이 둡니다. 머리글의 다른 링크는 그대로 씁니다.
    });
    return () => { alive = false; };
  }, []);

  return (
    <div className={styles.root}>
      <Button className={styles.toggle} popoverTarget="public-nav" aria-label="메뉴">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </Button>
      <nav id="public-nav" popover="auto" aria-label="메뉴" className={styles.menu}>
        <ActionLink variant="secondary" href="/stage" aria-current={current === "stage" ? "page" : undefined}>무대</ActionLink>
        {(hasFaq || current === "faq") && <ActionLink variant="secondary" href="/faq" aria-current={current === "faq" ? "page" : undefined}>FAQ</ActionLink>}
        <ActionLink href={apply.href} {...(apply.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          data-public-nav="apply" aria-current={current === "apply" ? "page" : undefined}>지원하기</ActionLink>
        <ActionLink variant="secondary" href="/login">단원 로그인</ActionLink>
      </nav>
    </div>
  );
}
