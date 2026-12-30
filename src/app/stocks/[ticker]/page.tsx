import { Suspense } from "react";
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
      <Suspense
        fallback={
          <div className="p-8 text-center text-xs text-slate-400">
            종목 워크스페이스를 불러오는 중...
          </div>
        }
      >
        <StockWorkspace
          initialStock={result.stock}
          holdings={result.holdings}
          transactions={result.transactions}
          news={result.news}
        />
      </Suspense>
    </AppShell>
  );
}
