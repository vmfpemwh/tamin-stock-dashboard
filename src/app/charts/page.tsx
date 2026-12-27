import { getDashboardData } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { MultiMetricCharts, SavedChartRow } from "@/components/MultiMetricCharts";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ChartsPage() {
  const data = await getDashboardData();

  let savedCharts: SavedChartRow[] = [];
  if (isSupabaseServerConfigured()) {
    try {
      const sb = await createSupabaseServerClient();
      const { data: rows } = await sb
        .from("saved_charts")
        .select("id, name, config_json, is_default, updated_at")
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true });
      savedCharts = (rows ?? []) as SavedChartRow[];
    } catch {
      savedCharts = [];
    }
  }

  const quickStocks = data.stocks.map((s) => ({
    ticker: s.ticker,
    name: s.name,
    status: s.status,
  }));

  return (
    <AppShell mode={data.mode}>
      <MultiMetricCharts
        initialSavedCharts={savedCharts}
        quickStocks={quickStocks}
      />
    </AppShell>
  );
}
