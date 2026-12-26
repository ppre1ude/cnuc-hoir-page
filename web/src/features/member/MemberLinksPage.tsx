"use client";

import { List, PageHeader, RowLink, Section } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";
import { isActiveMember } from "../auth/session";
import { useSessionState } from "../auth/SessionProvider";
import { memberLinkGroups } from "./memberLinks";
import styles from "./MemberLinksPage.module.css";

// 바깥 자료는 새 탭에서 열고(↗), 포털 안의 화면은 같은 탭에서 엽니다(→).
export function MemberLinksPage() {
  const { session } = useSessionState();
  return <main id="member-content" tabIndex={-1} className={ui.readingPage}>
    <PageHeader title="자료실" />
    {memberLinkGroups(isActiveMember(session)).map((group) => <Section key={group.title} title={group.title}>
      <List as="ul">{group.links.map((link) => <li key={link.href}>
        <RowLink href={link.href} {...(link.internal ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
          <span className={styles.text}><strong>{link.label}</strong>{link.note && <span className={styles.note}>{link.note}</span>}</span>
          <span aria-hidden="true" className={styles.arrow}>{link.internal ? "→" : "↗"}</span>
        </RowLink>
      </li>)}</List>
    </Section>)}
  </main>;
}
