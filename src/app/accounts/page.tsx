import { getDashboardData } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { AccountsPanel } from "@/components/AccountsPanel";
import { isSnapTradeConfigured } from "@/lib/snaptrade";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const data = await getDashboardData();
  return (
    <AppShell mode={data.mode}>
      <AccountsPanel
        accounts={data.accounts}
        initialHoldings={data.holdings}
        initialTransactions={data.transactions ?? []}
        initialSettings={data.settings}
        snapTradeReady={isSnapTradeConfigured()}
      />
    </AppShell>
  );
}
