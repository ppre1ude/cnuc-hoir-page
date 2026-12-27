import type { Metadata } from "next";
import { PageGate } from "../../../../features/auth/PageGate";
import { LedgerPage } from "../../../../features/ledger/LedgerPage";
import { LedgerSkeleton } from "../../../../features/ledger/LedgerSkeleton";

export const metadata: Metadata = { title: "회비 관리" };

export default function AdminLedgerPage() {
  return <main>
    <PageGate skeleton={<LedgerSkeleton manage />} permission="MANAGE_LEDGER"><LedgerPage manage /></PageGate>
  </main>;
}
