import { List, Panel, Skeleton, SkeletonRows } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";
import summary from "./AttendanceSummary.module.css";

// 세션을 기다리는 동안 내 출석 기록과 같은 틀로 자리를 잡습니다.
export function MyAttendanceSkeleton() {
  return <div className={ui.readingPage}>
    <div className={ui.pageHeader}><Skeleton width="var(--space-20)" height="calc(var(--text-title) * 1.2)" /></div>
    <Panel className={summary.summary}>
      <Skeleton width="18rem" height="var(--control-medium)" />
      <Skeleton height="var(--space-16)" />
    </Panel>
    <List><SkeletonRows count={4} /></List>
  </div>;
}
