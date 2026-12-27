import { Skeleton, SkeletonRows } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";
import layout from "../../components/ui/layout.module.css";
import styles from "./AttendanceSummary.module.css";

// 세션을 기다리는 동안 출석 통계와 같은 틀로 자리를 잡습니다. 라우트의 <main> 안에 놓입니다.
export function AttendanceStatsSkeleton() {
  return <div className={ui.page}>
    <div className={ui.pageHeader}><Skeleton width="var(--space-20)" height="calc(var(--text-title) * 1.2)" /></div>
    <div className={styles.controls}><Skeleton width="18rem" height="var(--control-medium)" /><Skeleton width="10rem" height="var(--control-medium)" /></div>
    <SkeletonRows count={6} className={layout.list} />
  </div>;
}
