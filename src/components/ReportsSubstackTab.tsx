"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  ExternalLink,
  RefreshCw,
  Plus,
  Settings2,
  Trash2,
  Check,
  Sparkles,
} from "lucide-react";
import type {
  SubstackPostItem,
  SubstackSource,
} from "@/lib/substack-sync";

interface ExternalLinkItem {
  label: string;
  badge: string;
  url: string;
}

interface DirectReportItem {
  title: string;
  date: string;
  url: string;
  source: string;
}

interface VicIdeaItem {
  title: string;
  ticker: string;
  author: string;
  date: string;
  url: string;
}

export function ReportsSubstackTab({
  ticker,
  companyName,
}: {
  ticker: string;
  companyName: string;
}) {
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [handle, setHandle] = useState("fredjou");
  const [sources, setSources] = useState<SubstackSource[]>([]);
  const [myPosts, setMyPosts] = useState<SubstackPostItem[]>([]);
  const [globalPosts, setGlobalPosts] = useState<SubstackPostItem[]>([]);
  const [vicIdeas, setVicIdeas] = useState<VicIdeaItem[]>([]);
  const [vicSearchUrl, setVicSearchUrl] = useState(
    `https://www.valueinvestorsclub.com/search/${encodeURIComponent(ticker)}`
  );
  const [edisonReports, setEdisonReports] = useState<DirectReportItem[]>([]);
  const [brokerArticles, setBrokerArticles] = useState<DirectReportItem[]>([]);
  const [externalLinks, setExternalLinks] = useState<ExternalLinkItem[]>([]);
  const [freeOnly, setFreeOnly] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newName, setNewName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const loadReports = useCallback(
    async (forceSync = false) => {
      if (forceSync) setSyncing(true);
      else setLoading(true);
      try {
        const qs = new URLSearchParams({ company: companyName });
        if (forceSync) qs.set("sync", "1");
        const res = await fetch(
          `/api/stocks/${encodeURIComponent(ticker)}/reports?${qs.toString()}`
        );
        if (res.ok) {
          const j = await res.json();
          setHandle(j.handle || "fredjou");
          setSources(j.sources ?? []);
          setMyPosts(j.my_substack_posts ?? []);
          setGlobalPosts(j.global_substack_posts ?? []);
          setVicIdeas(j.vic_ideas ?? []);
          if (j.vic_search_url) setVicSearchUrl(j.vic_search_url);
          setEdisonReports(j.edison_reports ?? []);
          setBrokerArticles(j.broker_articles ?? []);
          setExternalLinks(j.external_links ?? []);
          if (forceSync && j.sync) {
            if (j.sync.added?.length > 0) {
              setNotice(
                `새 구독 ${j.sync.added.length}건 자동 추가: ${j.sync.added.join(", ")}`
              );
            } else {
              setNotice(
                `@${j.handle} 공개 프로필 확인 완료 (공개 구독 ${j.sync.public_count}개 · 신규 없음)`
              );
            }
          }
        }
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [ticker, companyName]
  );

  useEffect(() => {
    void loadReports(false);
  }, [loadReports]);

  async function handleToggleSource(src: SubstackSource) {
    const nextActive = !src.is_active;
    setSources((prev) =>
      prev.map((s) => (s.id === src.id ? { ...s, is_active: nextActive } : s))
    );
    await fetch("/api/substack/sources", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: src.id, is_active: nextActive }),
    });
  }

  async function handleAddSource() {
    if (!newUrl.trim()) return;
    const res = await fetch("/api/substack/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), base_url: newUrl.trim() }),
    });
    if (res.ok) {
      setNewUrl("");
      setNewName("");
      setNotice("Substack 구독 소스를 추가했습니다.");
      void loadReports(false);
    }
  }

  async function handleDeleteSource(id: string) {
    setSources((prev) => prev.filter((s) => s.id !== id));
    await fetch(`/api/substack/sources?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  const filteredGlobal = freeOnly
    ? globalPosts.filter((p) => p.audience !== "only_paid")
    : globalPosts;

  const activeCount = sources.filter((s) => s.is_active).length;

  return (
    <div className="space-y-5">
      {/* External Full Report Links */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0b0f18] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-emerald-500" />
              {ticker} 풀 리포트 원문 바로가기
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Fidelity·Merrill 등에서 내려받은 PDF 리포트는 &lsquo;공시자료&rsquo; 탭에 올려 종목별로 영구 보관할 수 있습니다.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setManageOpen((o) => !o)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Substack 구독 관리 ({activeCount})
            </button>
            <button
              onClick={() => void loadReports(true)}
              disabled={syncing || loading}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`}
              />
              구독 자동 동기화
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {externalLinks.map((lnk) => (
            <a
              key={lnk.label}
              href={lnk.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] px-3 py-2 hover:border-emerald-500/50 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {lnk.label}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {lnk.badge}
                </div>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </a>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button
            onClick={() => setNotice(null)}
            className="text-xs underline cursor-pointer"
          >
            닫기
          </button>
        </div>
      )}

      {/* Collapsible Substack Subscription Manager */}
      {manageOpen && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                내 Substack 구독 피드 관리 (@{handle})
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Substack{" "}
                <a
                  href="https://substack.com/profile/edit"
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-600 dark:text-emerald-400 underline"
                >
                  프로필 설정(Subscription privacy)
                </a>
                에서 새로 구독한 투자 뉴스레터를 공개(Public)로 두면 &lsquo;구독 자동 동기화&rsquo; 시 자동으로 추가됩니다. 비투자 뉴스레터는 아래에서 꺼두시면 영구 제외됩니다.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {sources.map((src) => (
              <div
                key={src.id}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                  src.is_active
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : "border-slate-200 dark:border-slate-800 opacity-60"
                }`}
              >
                <button
                  onClick={() => void handleToggleSource(src)}
                  className="flex items-center gap-1.5 text-left min-w-0 flex-1 cursor-pointer"
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                      src.is_active
                        ? "bg-emerald-500 border-emerald-500 text-slate-950"
                        : "border-slate-400 dark:border-slate-600"
                    }`}
                  >
                    {src.is_active && <Check className="w-3 h-3" />}
                  </span>
                  <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {src.name}
                  </span>
                </button>
                <button
                  onClick={() => void handleDeleteSource(src.id)}
                  title="삭제"
                  className="text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="이름 (선택)"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white w-36"
            />
            <input
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="Substack 주소 추가 (예: https://example.substack.com)"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white flex-1 min-w-[220px]"
            />
            <button
              onClick={() => void handleAddSource()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              추가
            </button>
          </div>
        </div>
      )}

      {/* Section 1: My Subscribed Substacks Matching This Stock */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-500" />
            내 구독 Substack 중 {ticker} 언급 글 ({myPosts.length})
          </h3>
          <span className="text-[11px] text-slate-400">
            활성 투자 구독 {activeCount}곳 최신 35건씩 자동 스캔
          </span>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-400">
            구독 Substack 및 전체 딥다이브 리포트 검색 중...
          </div>
        ) : myPosts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-4 text-xs text-slate-500 dark:text-slate-400">
            현재 구독 중인 {activeCount}개 Substack의 최근 글에서는 {ticker} 언급이 없었습니다. 아래 Substack 전체 딥다이브 검색 결과를 확인해 보세요.
          </div>
        ) : (
          <div className="space-y-2">
            {myPosts.map((p) => (
              <a
                key={p.url}
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl border border-amber-500/30 bg-amber-500/5 hover:border-amber-500/60 p-3.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-700 dark:text-amber-300">
                        내 구독 · {p.publication_name}
                      </span>
                      {p.audience === "everyone" && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          무료 전문
                        </span>
                      )}
                      {p.audience === "only_paid" && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-500">
                          유료
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {p.published_at}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {p.title}
                    </div>
                    {p.subtitle && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {p.subtitle}
                      </p>
                    )}
                  </div>
                  <ExternalLink className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </div>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Section 2: Substack Global Deep-Dive Search */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Substack 전체 {ticker} 심층 분석 리포트 ({filteredGlobal.length})
          </h3>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-[#0b0f18] text-xs">
            <button
              onClick={() => setFreeOnly(false)}
              className={`px-2.5 py-0.5 rounded text-[11px] cursor-pointer ${
                !freeOnly
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium"
                  : "text-slate-500"
              }`}
            >
              전체
            </button>
            <button
              onClick={() => setFreeOnly(true)}
              className={`px-2.5 py-0.5 rounded text-[11px] cursor-pointer ${
                freeOnly
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium"
                  : "text-slate-500"
              }`}
            >
              무료 전문만
            </button>
          </div>
        </div>

        {!loading && filteredGlobal.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-4 text-xs text-slate-500 dark:text-slate-400">
            Substack 전체 검색에서 {ticker} 관련 심층 글이 아직 없습니다. 위 외부 풀 리포트 바로가기를 활용해 보세요.
          </div>
        ) : (
          <div className="space-y-2">
            {filteredGlobal.map((p) => (
              <a
                key={p.url}
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] hover:border-emerald-500/50 p-3.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {p.publication_name}
                      </span>
                      {p.audience === "everyone" && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium">
                          무료 전문
                        </span>
                      )}
                      {p.audience === "only_paid" && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-500">
                          유료
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {p.published_at}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {p.title}
                    </div>
                    {p.subtitle && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {p.subtitle}
                      </p>
                    )}
                  </div>
                  <ExternalLink className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </div>
              </a>
            ))}
          </div>
        )}
      </div>
      {/* Section 2.5: Value Investors Club (VIC) Direct Public Ideas */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Value Investors Club (VIC) {ticker} 아이디어 ({vicIdeas.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              공개된 45일 이전 글은 아래에 바로 표시되며, 최신 회원 전용 글은 우측 링크를 누르면 본인 브라우저 로그인 상태로 바로 열립니다.
            </p>
          </div>
          <a
            href={vicSearchUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-500/15 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/25"
          >
            VIC {ticker} 최신글까지 보기
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {!loading && vicIdeas.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-3.5 text-xs text-slate-500 dark:text-slate-400">
            공개(45일 경과) 목록에 {ticker} 글이 아직 없거나 최근 45일 이내 글만 존재할 수 있습니다. 우측 &lsquo;VIC {ticker} 최신글까지 보기&rsquo;에서 로그인 상태로 확인해 보세요.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {vicIdeas.map((idea) => (
              <a
                key={idea.url}
                href={idea.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-3 rounded-xl border border-indigo-500/25 bg-indigo-500/5 hover:border-indigo-500/55 p-3 transition-colors"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {idea.title} ({idea.ticker})
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    작성자: {idea.author} · {idea.date}
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Section 3: Open-Access Full Reports (Edison) & Broker Research Note Coverage */}
      {(edisonReports.length > 0 || brokerArticles.length > 0) && (
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            증권사 리서치 노트 · 공개 리포트 ({edisonReports.length + brokerArticles.length})
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Edison 무료 공개 리포트 및 Evercore·Goldman·Morgan Stanley·Jefferies·소형주 하우스 리서치 노트 분석 기사를 바로 모아 보여줍니다.
          </p>
          <div className="space-y-2">
            {[...edisonReports, ...brokerArticles].map((item, idx) => (
              <a
                key={`${item.url}-${idx}`}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] hover:border-emerald-500/50 p-3 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-500/15 text-blue-600 dark:text-blue-400">
                      {item.source}
                    </span>
                    {item.date && (
                      <span className="text-[11px] text-slate-400">
                        {item.date}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-1" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
