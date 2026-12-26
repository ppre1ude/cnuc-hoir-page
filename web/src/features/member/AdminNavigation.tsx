"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { can, type Permission } from "../auth/session";
import { useSessionState } from "../auth/SessionProvider";
import styles from "./MemberNavigation.module.css";

const links: { href: string; label: string; permission: Permission }[] = [
  { href: "/admin/members", label: "단원 정보 관리", permission: "VIEW_MEMBERS" },
  { href: "/admin/applications", label: "가입 승인", permission: "APPROVE_APPLICATIONS" },
  { href: "/admin/recruitments", label: "모집 관리", permission: "MANAGE_RECRUITMENT" },
  { href: "/admin/notices", label: "공지 관리", permission: "MANAGE_EVENTS" },
  { href: "/admin/faqs", label: "FAQ 관리", permission: "MANAGE_EVENTS" },
  { href: "/admin/events", label: "일정 관리", permission: "MANAGE_EVENTS" },
  { href: "/admin/attendance", label: "출석 통계", permission: "MANAGE_EVENTS" },
  { href: "/admin/ledger", label: "회비 관리", permission: "MANAGE_LEDGER" },
  { href: "/admin/supplies", label: "비품 관리", permission: "MANAGE_SUPPLIES" },
];

export function AdminNavigation() {
  const { session } = useSessionState();
  const pathname = usePathname();

  return <nav className={styles.subnav} aria-label="운영진 메뉴">
    <div className={styles.subnavInner}>{links.filter((link) => can(session, link.permission)).map(({ href, label }) => <Link key={href} href={href}
      aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}>{label}</Link>)}</div>
  </nav>;
}
