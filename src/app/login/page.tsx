"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import {
  createSupabaseBrowserClient,
  isSupabaseClientConfigured,
} from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!isSupabaseClientConfigured()) {
      router.push("/");
      return;
    }
    setLoading(true);
    try {
      const sb = createSupabaseBrowserClient();
      const { error: authErr } = await sb.auth.signInWithPassword({
        email,
        password,
      });
      if (authErr) {
        setError(`로그인 실패: ${authErr.message}`);
      } else {
        try {
          sessionStorage.setItem("tamin_tab_unlocked_at", String(Date.now()));
        } catch {
          // ignore
        }
        window.location.href = "/";
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `연결 오류: ${err.message}`
          : "로그인 중 오류가 발생했습니다."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-slate-50 dark:bg-[#090c12]">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-6 shadow-2xl">
        <div className="flex items-center gap-2.5 mb-6">
          <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-slate-900 dark:text-white">
              Tamin Stock OS
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">개인 전용 투자 대시보드</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} method="post" autoComplete="on" className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs text-slate-600 dark:text-slate-400 mb-1.5">
              이메일
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@example.com"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs text-slate-600 dark:text-slate-400 mb-1.5">
              비밀번호
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-2 text-sm transition-colors cursor-pointer"
          >
            {loading ? "확인 중..." : "잠금 해제"}
          </button>

          <p className="text-[11px] text-slate-500 text-center leading-relaxed">
            iPhone(Face ID) · Mac(Touch ID): 로그인 시 iCloud 암호 저장을 허용하면 다음부터 생체인증 1탭으로 자동 입력됩니다.
          </p>
        </form>
      </div>
    </div>
  );
}
