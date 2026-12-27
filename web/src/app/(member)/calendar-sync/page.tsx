import type { Metadata } from "next";
import { PageGate } from "../../../features/auth/PageGate";
import { CalendarSyncPage } from "../../../features/calendar/CalendarSyncPage";
import { CalendarSyncSkeleton } from "../../../features/calendar/CalendarSyncSkeleton";

export const metadata: Metadata = { title: "캘린더 연결" };

export default function Page() {
  return <PageGate skeleton={<CalendarSyncSkeleton />}><CalendarSyncPage /></PageGate>;
}
