"use client";

import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Lock, KeyRound, ShieldCheck } from "lucide-react";
import {
  startAuthentication,
  startRegistration,
  browserSupportsWebAuthn,
} from "@simplewebauthn/browser";
import {
  createSupabaseBrowserClient,
  isSupabaseClientConfigured,
} from "@/lib/supabase/client";

const TAB_UNLOCK_KEY = "tamin_tab_unlocked_at";
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes per tab

export function markCurrentTabUnlocked() {
  try {
    sessionStorage.setItem(TAB_UNLOCK_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function clearCurrentTabUnlocked() {
  try {
    sessionStorage.removeItem(TAB_UNLOCK_KEY);
  } catch {
    // ignore
  }
}

function isCurrentTabUnlocked(): boolean {
  try {
    const raw = sessionStorage.getItem(TAB_UNLOCK_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < IDLE_TIMEOUT_MS;
  } catch {
    return false;
  }
}

export function TabLockGuard({
  mode,
  children,
}: {
  mode: "supabase" | "local_preview";
  children: React.ReactNode;
}) {
  // Start locked on SSR/initial hydration in supabase mode so new tabs NEVER flash sensitive portfolio numbers
  const [unlocked, setUnlocked] = useState(mode !== "supabase");
  const [checking, setChecking] = useState(mode === "supabase");
  const [hasPasskey, setHasPasskey] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [canWebAuthn, setCanWebAuthn] = useState(false);

  const checkPasskeyStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/passkey/status");
      if (res.ok) {
        const j = await res.json();
        setHasPasskey((j.count ?? 0) > 0);
        if (j.email) setUserEmail(j.email);
        if ((j.count ?? 0) === 0) setShowPasswordForm(true);
      } else {
        setShowPasswordForm(true);
      }
    } catch {
      setShowPasswordForm(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== "supabase") {
      setUnlocked(true);
      setChecking(false);
      return;
    }
    setCanWebAuthn(browserSupportsWebAuthn());
    if (isCurrentTabUnlocked()) {
      setUnlocked(true);
      setChecking(false);
      return;
    }
    void checkPasskeyStatus();
  }, [mode, checkPasskeyStatus]);

  // Refresh idle timestamp on user activity while unlocked, and listen for manual lock event
  useEffect(() => {
    if (mode !== "supabase") return;
    const onLock = () => {
      clearCurrentTabUnlocked();
      setUnlocked(false);
      setChecking(true);
      void checkPasskeyStatus();
    };
    window.addEventListener("tamin-lock-now", onLock);
    return () => window.removeEventListener("tamin-lock-now", onLock);
  }, [mode, checkPasskeyStatus]);

  useEffect(() => {
    if (!unlocked || mode !== "supabase") return;
    let lastTouch = Date.now();
    const bump = () => {
      const now = Date.now();
      if (now - lastTouch > 30_000) {
        lastTouch = now;
        markCurrentTabUnlocked();
      }
    };
    const checkIdle = setInterval(() => {
      if (!isCurrentTabUnlocked()) {
        setUnlocked(false);
        setChecking(true);
        void checkPasskeyStatus();
      }
    }, 60_000);
    window.addEventListener("pointerdown", bump, { passive: true });
    window.addEventListener("keydown", bump, { passive: true });
    return () => {
      clearInterval(checkIdle);
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
    };
  }, [unlocked, mode, checkPasskeyStatus]);

  async function handleBiometricUnlock() {
    setError("");
    setBusy(true);
    try {
      const optRes = await fetch("/api/auth/passkey/verify");
      const options = await optRes.json();
      if (!optRes.ok) {
        setError(options.error || "생체인증 옵션을 불러오지 못했습니다.");
        setShowPasswordForm(true);
        return;
      }
      const assertion = await startAuthentication({ optionsJSON: options });
      const verRes = await fetch("/api/auth/passkey/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response: assertion }),
      });
      const verJson = await verRes.json();
      if (!verRes.ok || !verJson.verified) {
        setError(verJson.error || "생체인증 검증에 실패했습니다.");
        return;
      }
      markCurrentTabUnlocked();
      setUnlocked(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("NotAllowedError") || msg.includes("cancel")) {
        setError("생체인증이 취소되었습니다. 다시 누르거나 비밀번호로 해제하세요.");
      } else {
        setError("이 기기에서 Face ID / Touch ID 인증에 실패했습니다. 아래 비밀번호로 해제 후 기기를 등록해 주세요.");
        setShowPasswordForm(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordUnlock(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!isSupabaseClientConfigured()) {
      markCurrentTabUnlocked();
      setUnlocked(true);
      return;
    }
    setBusy(true);
    try {
      const sb = createSupabaseBrowserClient();
      const { error: authErr } = await sb.auth.signInWithPassword({
        email: userEmail,
        password,
      });
      if (authErr) {
        setError("비밀번호가 올바르지 않습니다.");
        return;
      }
      setPassword("");
      markCurrentTabUnlocked();
      setUnlocked(true);
    } catch {
      setError("잠금 해제 중 오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  }

  if (unlocked) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-slate-50 dark:bg-[#090c12] text-slate-900 dark:text-white">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-slate-900 dark:text-white">
              Tamin Stock OS 잠금
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              새 창 보안을 위해 본인 인증 후 열람합니다
            </p>
          </div>
        </div>

        {checking ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            인증 상태 확인 중...
          </div>
        ) : (
          <div className="space-y-4">
            {hasPasskey && canWebAuthn && (
              <button
                type="button"
                onClick={() => void handleBiometricUnlock()}
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-3 text-sm transition-colors cursor-pointer"
              >
                <Fingerprint className="w-5 h-5" />
                {busy ? "생체인증 확인 중..." : "Face ID / Touch ID로 잠금 해제"}
              </button>
            )}

            {hasPasskey && !showPasswordForm && (
              <button
                type="button"
                onClick={() => setShowPasswordForm(true)}
                className="w-full text-center text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                비밀번호로 대신 잠금 해제
              </button>
            )}

            {showPasswordForm && (
              <form
                onSubmit={handlePasswordUnlock}
                method="post"
                autoComplete="on"
                className="space-y-3 pt-1"
              >
                <div>
                  <label
                    htmlFor="unlock-email"
                    className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
                  >
                    이메일
                  </label>
                  <input
                    id="unlock-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    required
                    value={userEmail}
                    onChange={(e) => setUserEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="unlock-password"
                    className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
                  >
                    비밀번호
                  </label>
                  <input
                    id="unlock-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 text-white dark:text-slate-950 font-semibold py-2.5 text-sm cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {busy ? "확인 중..." : "비밀번호로 잠금 해제"}
                </button>

                {!hasPasskey && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed flex items-start gap-1.5 pt-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                    잠금 해제 후 상단의 <strong>생체인증</strong> 버튼에서 iPhone(Face ID)·Mac(Touch ID)을 등록하면 다음 새 창부터 1탭으로 열립니다.
                  </p>
                )}
              </form>
            )}

            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export async function registerCurrentDevicePasskey(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!browserSupportsWebAuthn()) {
    return {
      ok: false,
      message: "현재 브라우저는 Face ID / Touch ID 패스키를 지원하지 않습니다.",
    };
  }
  try {
    const optRes = await fetch("/api/auth/passkey/register");
    const options = await optRes.json();
    if (!optRes.ok) {
      return { ok: false, message: options.error || "등록 준비 실패" };
    }
    const attResp = await startRegistration({ optionsJSON: options });
    const verRes = await fetch("/api/auth/passkey/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ response: attResp }),
    });
    const verJson = await verRes.json();
    if (!verRes.ok || !verJson.verified) {
      return { ok: false, message: verJson.error || "등록 검증 실패" };
    }
    return {
      ok: true,
      message: `${verJson.passkey?.device_name || "이 기기"} 생체인증 등록 완료!`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("InvalidStateError")) {
      return { ok: true, message: "이 기기는 이미 등록되어 있습니다." };
    }
    if (msg.includes("NotAllowedError") || msg.includes("cancel")) {
      return { ok: false, message: "등록이 취소되었습니다." };
    }
    return { ok: false, message: msg || "패스키 등록 중 오류가 발생했습니다." };
  }
}
