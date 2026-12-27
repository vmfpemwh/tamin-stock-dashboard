export function formatCurrency(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return "-";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: val >= 1000 ? 0 : 2,
  }).format(val);
}

export function formatMarketCap(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return "-";
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(1)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(0)}M`;
  return `$${val.toLocaleString()}`;
}

export function formatPct(
  val: number | null | undefined,
  signed = false
): string {
  if (val == null || Number.isNaN(val)) return "-";
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(1)}%`;
}

export function formatMultiple(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return "-";
  return `${val.toFixed(1)}x`;
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMs = Date.now() - d.getTime();
  const diffHours = Math.floor(diffMs / 3600000);
  if (diffHours < 1) return "방금 전";
  if (diffHours < 24) return `${diffHours}시간 전`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}일 전`;
  return d.toISOString().slice(0, 10);
}

export function fearGreedMeta(score: number | null): {
  label: string;
  color: string;
  bg: string;
} {
  if (score == null) {
    return { label: "데이터 없음", color: "text-slate-400", bg: "bg-slate-800" };
  }
  if (score <= 25) {
    return {
      label: "극단적 공포 (Extreme Fear)",
      color: "text-emerald-400",
      bg: "bg-emerald-500/15 border-emerald-500/30",
    };
  }
  if (score <= 45) {
    return {
      label: "공포 (Fear)",
      color: "text-teal-300",
      bg: "bg-teal-500/15 border-teal-500/30",
    };
  }
  if (score <= 55) {
    return {
      label: "중립 (Neutral)",
      color: "text-slate-200",
      bg: "bg-slate-700/40 border-slate-600/40",
    };
  }
  if (score <= 75) {
    return {
      label: "탐욕 (Greed)",
      color: "text-amber-300",
      bg: "bg-amber-500/15 border-amber-500/30",
    };
  }
  return {
    label: "극단적 탐욕 (Extreme Greed)",
    color: "text-rose-400",
    bg: "bg-rose-500/15 border-rose-500/30",
  };
}
