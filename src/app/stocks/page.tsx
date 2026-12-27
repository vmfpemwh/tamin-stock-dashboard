import { getDashboardData } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { StocksTable } from "@/components/StocksTable";

export const dynamic = "force-dynamic";

export default async function StocksPage() {
  const data = await getDashboardData();
  return (
    <AppShell mode={data.mode}>
      <StocksTable initialStocks={data.stocks} />
    </AppShell>
  );
}
