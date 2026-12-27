import { Panel, Skeleton, SkeletonRows } from "../../components/ui";
import ui from "../../components/ui/ui.module.css";
import layout from "../../components/ui/layout.module.css";

// 세션이나 자료를 기다리는 동안 모집 관리 화면과 같은 틀로 자리를 잡습니다. 라우트의 <main> 안에 놓입니다.
export function RecruitmentManagerSkeleton() {
  return <div className={ui.page}>
    <div className={ui.pageHeader}>
      <Skeleton width="var(--space-20)" height="calc(var(--text-title) * 1.2)" />
      <Skeleton width="7rem" height="var(--control-medium)" />
    </div>
    <SkeletonRows count={3} className={layout.list} />
  </div>;
}

export function RecruitmentFormSkeleton() {
  return <div className={ui.page}>
    <div className={layout.back}><Skeleton width="var(--space-20)" /></div>
    <div className={ui.pageHeader}><Skeleton width="10rem" height="calc(var(--text-title) * 1.2)" /></div>
    <Panel><div className={layout.form}>
      <div className={layout.field}><Skeleton width="20%" /><Skeleton height="var(--control-medium)" /></div>
      <div className={layout.field}><Skeleton width="20%" /><Skeleton height="var(--control-medium)" /></div>
      <div className={layout.field}><Skeleton width="20%" /><Skeleton height="var(--space-20)" /></div>
    </div></Panel>
  </div>;
}

export function RecruitApplicationsSkeleton() {
  return <div className={ui.page}>
    <div className={layout.back}><Skeleton width="var(--space-20)" /></div>
    <div className={ui.pageHeader}><Skeleton width="12rem" height="calc(var(--text-title) * 1.2)" /></div>
    <SkeletonRows count={5} className={layout.list} />
  </div>;
}
