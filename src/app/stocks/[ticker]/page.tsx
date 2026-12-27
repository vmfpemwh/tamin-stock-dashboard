import { notFound } from "next/navigation";
import { getStockByTicker } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { StockWorkspace } from "@/components/StockWorkspace";

export const dynamic = "force-dynamic";

export default async function StockDetailPage({
  params,
}: {
  params: Promise<{ ticker: string }>;
}) {
  const { ticker } = await params;
  const result = await getStockByTicker(ticker);
  if (!result.stock) {
    notFound();
  }

  return (
    <AppShell mode={result.mode}>
      <StockWorkspace
        initialStock={result.stock}
        holdings={result.holdings}
        transactions={result.transactions}
        news={result.news}
      />
    </AppShell>
  );
}
