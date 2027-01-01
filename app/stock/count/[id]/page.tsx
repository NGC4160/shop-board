import { MonthlyCountSession } from "@/components/stock/monthly-session";

export default async function MonthlyCountSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MonthlyCountSession id={id} />;
}
