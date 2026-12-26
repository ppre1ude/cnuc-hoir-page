import type { Metadata } from "next";
import { PageGate } from "../../../../features/auth/PageGate";
import { SuppliesPage } from "../../../../features/supply/SuppliesPage";
import { SuppliesSkeleton } from "../../../../features/supply/SuppliesSkeleton";

export const metadata: Metadata = { title: "비품 관리" };

export default function AdminSuppliesPage() {
  return <main>
    <PageGate skeleton={<SuppliesSkeleton manage />} permission="MANAGE_SUPPLIES"><SuppliesPage manage /></PageGate>
  </main>;
}
