import { isSupabaseServerConfigured } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";
import { GuruDetailView } from "@/components/GuruDetailView";

export const dynamic = "force-dynamic";

export default async function GuruDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const mode = isSupabaseServerConfigured() ? "supabase" : "local_preview";
  return (
    <AppShell mode={mode}>
      <GuruDetailView slug={slug} />
    </AppShell>
  );
}
