import { brandIcon } from "../../../lib/brand-icon";

const sizes = ["192", "512"];

export function generateStaticParams() {
  return sizes.map((size) => ({ size }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  if (!sizes.includes(size)) return new Response(null, { status: 404 });
  return brandIcon(Number(size));
}
