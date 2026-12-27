import { getDashboardData } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { StockScreener, SavedScreenRow } from "@/components/StockScreener";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ScreenerPage() {
  const data = await getDashboardData();

  let savedScreens: SavedScreenRow[] = [];
  let sectors: string[] = [];
  if (isSupabaseServerConfigured()) {
    try {
      const sb = await createSupabaseServerClient();
      const { data: sRows } = await sb
        .from("saved_screens")
        .select("id, name, config_json, updated_at")
        .order("created_at", { ascending: true });
      savedScreens = (sRows ?? []) as SavedScreenRow[];

      const { data: secRows } = await sb
        .from("screener_universe")
        .select("sector")
        .not("sector", "is", null)
        .limit(5000);
      sectors = Array.from(
        new Set(
          (secRows ?? [])
            .map((r: { sector: string | null }) => r.sector)
            .filter(Boolean) as string[]
        )
      ).sort();
    } catch {
      savedScreens = [];
    }
  }

  const userStockStatus: Record<string, string> = {};
  for (const s of data.stocks) {
    userStockStatus[s.ticker.toUpperCase()] = s.status;
  }

  return (
    <AppShell mode={data.mode}>
      <StockScreener
        initialSavedScreens={savedScreens}
        availableSectors={sectors}
        initialUserStockStatus={userStockStatus}
      />
    </AppShell>
  );
}
