"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Briefcase,
  Calculator,
  CheckCheck,
  Clock,
  Eye,
  EyeOff,
  Filter,
  Fingerprint,
  FlaskConical,
  Layers,
  LayoutDashboard,
  LineChart,
  Lock,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  createSupabaseBrowserClient,
  isSupabaseClientConfigured,
} from "@/lib/supabase/client";
import {
  clearCurrentTabUnlocked,
  registerCurrentDevicePasskey,
  TabLockGuard,
} from "./TabLockGuard";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

interface AppShellProps {
  mode: "supabase" | "local_preview";
  children: React.ReactNode;
}

interface PasskeyRow {
  id: string;
  device_name: string;
  created_at: string;
  last_used_at: string | null;
}

const NAV_ITEMS = [
  { href: "/", label: "홈 보드", shortLabel: "홈", icon: LayoutDashboard },
  { href: "/portfolios", label: "포트폴리오", shortLabel: "포트", icon: Wallet },
  { href: "/stocks", label: "리서치 종목", shortLabel: "종목", icon: Layers },
  { href: "/charts", label: "멀티 차트", shortLabel: "차트", icon: LineChart },
  { href: "/screener", label: "스크리너", shortLabel: "스크린", icon: Filter },
  { href: "/gurus", label: "구루 13F", shortLabel: "구루", icon: Users },
  { href: "/models", label: "모델 허브", shortLabel: "모델", icon: Calculator },
];

export function AppShell({ mode, children }: AppShellProps) {
  const pathname = usePathname();
  const [isDark, setIsDark] = useState(true);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [checkingAlerts, setCheckingAlerts] = useState(false);
  const [checkAlertsMsg, setCheckAlertsMsg] = useState<string | null>(null);
  const [passkeys, setPasskeys] = useState<PasskeyRow[]>([]);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null);

  const {
    businessOwnerMode,
    toggleBusinessOwnerMode,
    privacyMode,
    togglePrivacyMode,
    recentTickers,
    unreadAlertsCount,
    alertLogs,
    refreshAlertLogs,
    markAllAlertsRead,
  } = useDashboardPreferences();

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleTheme() {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (nextDark) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("tamin-theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("tamin-theme", "light");
    }
  }

  async function openSecurityModal() {
    setSecurityModalOpen(true);
    setPasskeyMsg(null);
    if (mode !== "supabase") return;
    try {
      const res = await fetch("/api/auth/passkey/status");
      if (res.ok) {
        const j = await res.json();
        setPasskeys(j.passkeys ?? []);
      }
    } catch {
      // ignore
    }
  }

  async function handleCheckAlertsNow() {
    setCheckingAlerts(true);
    setCheckAlertsMsg(null);
    try {
      const res = await fetch("/api/alerts/check", { method: "POST" });
      if (res.ok) {
        const j = await res.json();
        setCheckAlertsMsg(
          `활성 알림 ${j.checked ?? 0}건 점검 완료 (신규 발동 ${j.triggered ?? 0}건)`
        );
        await refreshAlertLogs();
      } else {
        setCheckAlertsMsg("알림 점검 중 오류가 발생했습니다.");
      }
    } catch {
      setCheckAlertsMsg("네트워크 오류가 발생했습니다.");
    } finally {
      setCheckingAlerts(false);
    }
  }

  async function handleRegisterDevice() {
    setPasskeyBusy(true);
    setPasskeyMsg(null);
    const res = await registerCurrentDevicePasskey();
    setPasskeyMsg(res.message);
    if (res.ok) {
      const st = await fetch("/api/auth/passkey/status");
      if (st.ok) {
        const j = await st.json();
        setPasskeys(j.passkeys ?? []);
      }
    }
    setPasskeyBusy(false);
  }

  async function handleDeletePasskey(id: string) {
    setPasskeys((prev) => prev.filter((p) => p.id !== id));
    await fetch(`/api/auth/passkey/register?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  function handleLockNow() {
    setSecurityModalOpen(false);
    clearCurrentTabUnlocked();
    window.dispatchEvent(new Event("tamin-lock-now"));
  }

  async function handleLogout() {
    clearCurrentTabUnlocked();
    if (!isSupabaseClientConfigured()) return;
    const sb = createSupabaseBrowserClient();
    await sb.auth.signOut();
    window.location.href = "/login";
  }

  return (
    <TabLockGuard mode={mode}>
      <div className="min-h-screen flex flex-col">
        <header
          className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 backdrop-blur-md"
          style={{ backgroundColor: "var(--bg-header)" }}
        >
          {/* Row 1: Brand + Desktop Nav + Controls */}
          <div className="max-w-7xl mx-auto px-3 sm:px-5 h-13 sm:h-14 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 lg:gap-4 min-w-0">
              <Link
                href="/"
                className="flex items-center gap-2 font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-sm font-bold shrink-0">
                  T
                </span>
                <span className="text-sm sm:text-base hidden xl:inline">Tamin Stock OS</span>
                <span className="text-sm sm:text-base xl:hidden">Tamin</span>
              </Link>

              {/* Desktop Navigation (7 Tabs) */}
              <nav className="hidden md:flex items-center gap-0.5 lg:gap-1">
                {NAV_ITEMS.map((item) => {
                  const active =
                    item.href === "/"
                      ? pathname === "/"
                      : item.href === "/portfolios"
                      ? pathname.startsWith("/portfolios") || pathname.startsWith("/accounts")
                      : pathname.startsWith(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs lg:text-sm whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? "bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-white font-medium"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {/* Business Owner Mode Toggle (TIKR-inspired price blinding) */}
              <button
                onClick={toggleBusinessOwnerMode}
                title="Business Owner Mode: 주가·시총·멀티플을 가리고 사업의 질(매출·ROIC·마진·FCF)만 먼저 판단합니다"
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors whitespace-nowrap ${
                  businessOwnerMode
                    ? "bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300 font-semibold"
                    : "border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Briefcase className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">
                  {businessOwnerMode ? "오너 모드 ON" : "오너 모드"}
                </span>
              </button>

              {/* Privacy Eye Toggle (SA-inspired balance masking) */}
              <button
                onClick={togglePrivacyMode}
                title={privacyMode ? "금액 표시하기" : "달러 평가액 가리기 (프라이버시 모드)"}
                className={`inline-flex items-center justify-center p-1.5 rounded-lg text-xs border cursor-pointer transition-colors ${
                  privacyMode
                    ? "bg-indigo-500/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-300"
                    : "border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {privacyMode ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>

              {/* Alerts Bell */}
              <div className="relative">
                <button
                  onClick={() => {
                    setAlertsOpen((prev) => !prev);
                    setCheckAlertsMsg(null);
                  }}
                  title="가격·밸류에이션 알림"
                  className="relative inline-flex items-center justify-center p-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {unreadAlertsCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                      {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                    </span>
                  )}
                </button>

                {alertsOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] shadow-2xl p-3.5 z-50 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-emerald-500" />
                        가격 · 밸류에이션 알림
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => void handleCheckAlertsNow()}
                          disabled={checkingAlerts}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${checkingAlerts ? "animate-spin" : ""}`}
                          />
                          지금 체크
                        </button>
                        {unreadAlertsCount > 0 && (
                          <button
                            onClick={() => void markAllAlertsRead()}
                            title="모두 읽음"
                            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => setAlertsOpen(false)}
                          className="p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {checkAlertsMsg && (
                      <div className="text-[11px] rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300">
                        {checkAlertsMsg}
                      </div>
                    )}

                    <div className="max-h-64 overflow-y-auto space-y-1.5">
                      {alertLogs.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">
                          아직 발동된 알림이 없습니다.
                          <br />
                          종목 상세나 워치리스트에서 목표가·밸류에이션 알림을 등록해 보세요.
                        </div>
                      ) : (
                        alertLogs.slice(0, 12).map((log) => (
                          <Link
                            key={log.id}
                            href={`/stocks/${encodeURIComponent(log.ticker)}`}
                            onClick={() => setAlertsOpen(false)}
                            className={`block rounded-xl border px-3 py-2 text-xs transition-colors ${
                              log.is_read
                                ? "border-slate-200/70 dark:border-slate-800 text-slate-500 dark:text-slate-400"
                                : "border-emerald-500/30 bg-emerald-500/5 text-slate-900 dark:text-slate-100"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{log.ticker}</span>
                              <span className="text-[10px] text-slate-400">
                                {log.triggered_at?.slice(0, 10)}
                              </span>
                            </div>
                            <p className="text-[11px] mt-0.5 leading-snug">{log.message}</p>
                          </Link>
                        ))
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-[11px]">
                      <Link
                        href="/portfolios?tab=alerts"
                        onClick={() => setAlertsOpen(false)}
                        className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline"
                      >
                        전체 알림 관리 →
                      </Link>
                      <Link
                        href="/portfolios?tab=watchlists"
                        onClick={() => setAlertsOpen(false)}
                        className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      >
                        워치리스트 보기
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              {/* Theme Toggle */}
              <button
                onClick={toggleTheme}
                title={isDark ? "라이트 테마로 전환" : "다크 테마로 전환"}
                className="inline-flex items-center justify-center p-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
              >
                {isDark ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-indigo-500" />
                )}
              </button>

              {mode === "supabase" ? (
                <>
                  <button
                    onClick={() => void openSecurityModal()}
                    title="Face ID / Touch ID 생체인증 설정 및 화면 잠금"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 cursor-pointer whitespace-nowrap"
                  >
                    <Fingerprint className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden xl:inline">생체인증</span>
                  </button>
                  <button
                    onClick={handleLogout}
                    title="로그아웃"
                    className="inline-flex items-center justify-center p-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/60 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 whitespace-nowrap">
                  <FlaskConical className="w-3 h-3" />
                  프리뷰
                </span>
              )}
            </div>
          </div>

          {/* Business Owner Mode Active Banner */}
          {businessOwnerMode && (
            <div className="bg-amber-500/15 border-t border-amber-500/30 px-3 py-1 text-center text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-center gap-2">
              <Briefcase className="w-3.5 h-3.5 shrink-0" />
              <span>
                <strong>Business Owner Mode 활성화됨</strong>: 가격 앵커링을 막기 위해 주가·시총·밸류에이션 멀티플을 가렸습니다. 기업의 본질(매출·ROIC·마진·FCF)을 먼저 판단하세요.
              </span>
              <button
                onClick={toggleBusinessOwnerMode}
                className="underline font-semibold cursor-pointer ml-1"
              >
                해제
              </button>
            </div>
          )}

          {/* Recently Viewed Ticker Strip (GuruFocus-inspired) */}
          {recentTickers.length > 0 && (
            <div className="hidden sm:flex items-center gap-1.5 max-w-7xl mx-auto px-5 py-1 border-t border-slate-200/60 dark:border-slate-800/60 overflow-x-auto">
              <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 shrink-0 mr-1">
                <Clock className="w-3 h-3" />
                최근 본 종목
              </span>
              {recentTickers.map((t) => (
                <Link
                  key={t.ticker}
                  href={`/stocks/${encodeURIComponent(t.ticker)}`}
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 hover:border-emerald-500/40 hover:text-emerald-600 dark:hover:text-emerald-300 whitespace-nowrap transition-colors"
                >
                  {t.ticker}
                </Link>
              ))}
            </div>
          )}

          {/* Row 2: Clean Mobile Navigation Bar (7 equal columns, compact) */}
          <nav className="grid grid-cols-7 md:hidden border-t border-slate-200/80 dark:border-slate-800/80 px-0.5 py-1">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : item.href === "/portfolios"
                  ? pathname.startsWith("/portfolios") || pathname.startsWith("/accounts")
                  : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] whitespace-nowrap transition-colors ${
                    active
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.shortLabel}</span>
                </Link>
              );
            })}
          </nav>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-6">
          {children}
        </main>
      </div>

      {/* Face ID / Touch ID Device Passkey Modal */}
      {securityModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Fingerprint className="w-4 h-4 text-emerald-500" />
                Face ID · Touch ID 잠금 설정
              </h3>
              <button
                onClick={() => setSecurityModalOpen(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              새 탭·새 창에서 대시보드를 열거나 30분 이상 비활성 상태가 되면 자동으로 잠깁니다. 아래에서 현재 기기(iPhone Face ID / Mac Touch ID)를 등록해 두면 생체인증 1탭으로 즉시 잠금 해제할 수 있습니다.
            </p>

            <button
              onClick={() => void handleRegisterDevice()}
              disabled={passkeyBusy}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-2.5 text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {passkeyBusy
                ? "기기 생체인증 등록 중..."
                : "이 기기 Face ID / Touch ID 등록"}
            </button>

            {passkeyMsg && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {passkeyMsg}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                등록된 기기 ({passkeys.length})
              </div>
              {passkeys.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-3 text-xs text-slate-400 text-center">
                  아직 등록된 기기가 없습니다. 위 버튼을 눌러 iPhone과 Mac을 각각 등록해 주세요.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {passkeys.map((pk) => (
                    <div
                      key={pk.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {pk.device_name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          등록 {pk.created_at?.slice(0, 10)}
                          {pk.last_used_at
                            ? ` · 최근 사용 ${pk.last_used_at.slice(0, 10)}`
                            : ""}
                        </div>
                      </div>
                      <button
                        onClick={() => void handleDeletePasskey(pk.id)}
                        title="기기 삭제"
                        className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={handleLockNow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                지금 화면 잠그기
              </button>
              <button
                onClick={() => setSecurityModalOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </TabLockGuard>
  );
}
