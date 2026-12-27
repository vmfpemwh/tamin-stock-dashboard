import { getDashboardData } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { HomeDashboard } from "@/components/HomeDashboard";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const data = await getDashboardData();
  return (
    <AppShell mode={data.mode}>
      <HomeDashboard data={data} />
    </AppShell>
  );
}
