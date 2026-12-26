import type { ReactNode } from "react";
import Link from "next/link";
import { BrandLogo } from "../../components/ui";
import { PublicNav } from "./PublicNav";
import styles from "./PublicShell.module.css";

/**
 * 공개 메인 밖의 공개 페이지(무대, 자주 묻는 질문, 지원)가 함께 쓰는 머리글과 본문 틀.
 * 글꼴은 페이지 파일만 불러올 수 있어(next/font) 글꼴 변수 클래스를 font로 받습니다.
 */
export function PublicShell({ font, current, reading = false, children }: {
  font: string; current: "stage" | "faq" | "apply"; reading?: boolean; children: ReactNode;
}) {
  return (
    <div className={`${font} ${styles.page}`}>
      <header className={styles.header}>
        <Link href="/" aria-label="전남대학교 합창단 처음으로"><BrandLogo className={styles.logo} alt="" /></Link>
        <PublicNav current={current} />
      </header>
      <main className={reading ? styles.reading : styles.main}>{children}</main>
    </div>
  );
}
