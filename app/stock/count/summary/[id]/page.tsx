import { MonthlySummary } from "@/components/stock/monthly-summary";

export default async function MonthlySummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MonthlySummary id={id} />;
}
