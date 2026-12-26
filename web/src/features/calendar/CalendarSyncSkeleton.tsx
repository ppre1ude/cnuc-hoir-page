import { Skeleton, SkeletonRows } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";
import layout from "../../components/ui/layout.module.css";

// 세션을 기다리는 동안 캘린더 연결 화면과 같은 틀로 자리를 잡습니다.
export function CalendarSyncSkeleton() {
  return <div className={ui.readingPage}>
    <div className={layout.back}><Skeleton width="var(--space-16)" /></div>
    <div className={ui.pageHeader}><Skeleton width="10rem" height="calc(var(--text-title) * 1.2)" /></div>
    <SkeletonRows count={3} />
  </div>;
}
