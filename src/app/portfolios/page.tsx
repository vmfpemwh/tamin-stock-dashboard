import { Suspense } from "react";
import { getDashboardData } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { PortfoliosHub } from "@/components/PortfoliosHub";
import { isSnapTradeConfigured } from "@/lib/snaptrade";

export const dynamic = "force-dynamic";

export default async function PortfoliosPage() {
  const data = await getDashboardData();
  return (
    <AppShell mode={data.mode}>
      <Suspense fallback={<div className="p-8 text-xs text-slate-400">불러오는 중...</div>}>
        <PortfoliosHub
          accounts={data.accounts}
          initialHoldings={data.holdings}
          initialTransactions={data.transactions ?? []}
          initialSettings={data.settings}
          snapTradeReady={isSnapTradeConfigured()}
        />
      </Suspense>
    </AppShell>
  );
}
