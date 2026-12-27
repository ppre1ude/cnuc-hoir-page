import type { Metadata } from "next";
import { AttendanceStatsPage } from "../../../../features/attendance/AttendanceStatsPage";
import { AttendanceStatsSkeleton } from "../../../../features/attendance/AttendanceStatsSkeleton";
import { PageGate } from "../../../../features/auth/PageGate";

export const metadata: Metadata = { title: "출석 통계" };

export default function AdminAttendancePage() {
  return <main>
    <PageGate skeleton={<AttendanceStatsSkeleton />} permission="MANAGE_EVENTS"><AttendanceStatsPage /></PageGate>
  </main>;
}
