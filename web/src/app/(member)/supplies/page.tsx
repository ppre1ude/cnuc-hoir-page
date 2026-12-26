import type { Metadata } from "next";
import { PageGate } from "../../../features/auth/PageGate";
import { SuppliesPage } from "../../../features/supply/SuppliesPage";
import { SuppliesSkeleton } from "../../../features/supply/SuppliesSkeleton";

export const metadata: Metadata = { title: "비품 대여" };

export default function Page() {
  return <PageGate skeleton={<SuppliesSkeleton />} activeOnly><SuppliesPage /></PageGate>;
}
