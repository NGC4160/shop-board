import { StockItemPage } from "@/components/stock/stock-item";

export default async function StockItemRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ do?: string; line?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const start = query.do === "receive" || query.do === "use" || query.do === "count" ? query.do : null;
  return <StockItemPage id={id} startAction={start} startLine={typeof query.line === "string" ? query.line : null} />;
}
