import type { Metadata } from "next";
import { PageGate } from "../../../features/auth/PageGate";
import { LedgerPage } from "../../../features/ledger/LedgerPage";
import { LedgerSkeleton } from "../../../features/ledger/LedgerSkeleton";

export const metadata: Metadata = { title: "회비 사용 내역" };

export default function Page() {
  return <PageGate skeleton={<LedgerSkeleton />} activeOnly><LedgerPage /></PageGate>;
}
