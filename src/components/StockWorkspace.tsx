"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BookmarkPlus,
  BookOpen,
  Calculator,
  Check,
  CheckSquare,
  FileText,
  FolderOpen,
  GitCompare,
  HelpCircle,
  MessageSquareText,
  Newspaper,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Square,
  Target,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  AccountTransactionRecord,
  HoldingRecord,
  NewsItem,
  QuarterlyUpdate,
  StockNote,
  StockQuestion,
  StockRecord,
  StockStatus,
  StockTodo,
  ThesisData,
} from "@/lib/types";
import {
  formatCurrency,
  formatMarketCap,
  formatMultiple,
  formatPct,
  formatRelativeDate,
} from "@/lib/format";
import { StockAnalyticsStrip } from "./StockAnalyticsStrip";
import { FilingsAndSourcesTab } from "./FilingsAndSourcesTab";
import { ReportsSubstackTab } from "./ReportsSubstackTab";
import { ValuationDcfTab } from "./ValuationDcfTab";
import { PeersCompareTab } from "./PeersCompareTab";
import { QuickAlertModal } from "./QuickAlertModal";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

const NOTION_TEMPLATE_MD = `## 1. Company Overview
- 비즈니스 모델 및 매출 세그먼트:
- 핵심 성장 동력:

## 2. Industry & Market
- 시장 규모 및 성장률:
- Porter's Five Forces / 규제 환경:

## 3. Competitive Landscape & Moat
- 주요 경쟁사 비교:
- 경제적 해자 (Moat):

## 4. Management & Capital Allocation
- 경영진 트랙레코드 및 지분율:
- 자사주 매입 / M&A / 배당 정책:

## 5. Financial Analysis
- 매출·마진·비용 구조 (일회성 항목 분리):
- 재무상태표 및 FCF 창출 능력:

## 6. Valuation & Margin of Safety
- Bear / Base / Bull 시나리오:
- Badolato FCFF / Reverse DCF 기대수익률:`;

type TabKey =
  | "thesis"
  | "valuation"
  | "peers"
  | "notes"
  | "todo"
  | "sources"
  | "quarterly"
  | "news"
  | "sa_analysis"
  | "reports";

interface SeekingAlphaArticle {
  id: string;
  title: string;
  author: string;
  published_at: string;
  url: string;
  kind: "analysis" | "transcript";
  rating?: "Strong Buy" | "Buy" | "Hold" | "Sell" | "Strong Sell" | null;
  comment_count?: number | null;
}

function saRatingBadgeClass(
  rating?: SeekingAlphaArticle["rating"]
): string {
  switch (rating) {
    case "Strong Buy":
      return "bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40";
    case "Buy":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25";
    case "Hold":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30";
    case "Sell":
      return "bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/25";
    case "Strong Sell":
      return "bg-rose-600/25 text-rose-700 dark:text-rose-300 border border-rose-500/45";
    default:
      return "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400";
  }
}

export function StockWorkspace({
  initialStock,
  holdings,
  transactions = [],
  news: initialNews,
}: {
  initialStock: StockRecord;
  holdings: HoldingRecord[];
  transactions?: AccountTransactionRecord[];
  news: NewsItem[];
}) {
  const searchParams = useSearchParams();
  const { businessOwnerMode, privacyMode, recordVisitedTicker } =
    useDashboardPreferences();
  const [stock, setStock] = useState<StockRecord>(initialStock);
  const initialUrlTab = searchParams.get("tab") as TabKey | null;
  const [tab, setTab] = useState<TabKey>(initialUrlTab || "thesis");
  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [wlAddedMsg, setWlAddedMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");

  useEffect(() => {
    recordVisitedTicker(initialStock.ticker, initialStock.name);
  }, [initialStock.ticker, initialStock.name, recordVisitedTicker]);

  async function handleQuickAddToWatchlist() {
    try {
      const wlRes = await fetch("/api/watchlists");
      if (!wlRes.ok) return;
      const wlJson = await wlRes.json();
      const firstWl = wlJson.watchlists?.[0];
      if (!firstWl) return;
      const addRes = await fetch("/api/watchlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          watchlist_id: firstWl.id,
          ticker: stock.ticker,
          company_name: stock.name,
          target_buy_price: stock.target_price,
        }),
      });
      if (addRes.ok) {
        setWlAddedMsg(`"${firstWl.name}"에 추가됨`);
        setTimeout(() => setWlAddedMsg(null), 3000);
      }
    } catch {
      // ignore
    }
  }

  // Multi-notes state + Undo history stack (Ctrl+Z)
  const [notes, setNotes] = useState<StockNote[]>(() => {
    if (initialStock.notes && initialStock.notes.length > 0) {
      return initialStock.notes;
    }
    return [
      {
        id: "legacy-default",
        title: "기본 리서치 노트",
        content_md: initialStock.research_notes_md || "",
        sort_order: 0,
        created_at: initialStock.updated_at,
        updated_at: initialStock.updated_at,
      },
    ];
  });
  const [activeNoteId, setActiveNoteId] = useState<string>(
    initialStock.notes?.[0]?.id || "legacy-default"
  );
  const [undoStack, setUndoStack] = useState<Record<string, string[]>>({});
  const [newNoteTitle, setNewNoteTitle] = useState("");

  // Live news state (auto-fetches when empty, e.g. ADBE)
  const [newsList, setNewsList] = useState<NewsItem[]>(initialNews);
  const [loadingNews, setLoadingNews] = useState(false);
  const [newsFetchedOnce, setNewsFetchedOnce] = useState(initialNews.length > 0);

  // Seeking Alpha Analysis tab state
  const [saArticles, setSaArticles] = useState<SeekingAlphaArticle[]>([]);
  const [saSymbolUrl, setSaSymbolUrl] = useState(
    `https://seekingalpha.com/symbol/${initialStock.ticker}/analysis`
  );
  const [loadingSa, setLoadingSa] = useState(false);
  const [saFetchedOnce, setSaFetchedOnce] = useState(false);
  const [saFilter, setSaFilter] = useState<"analysis" | "all">("analysis");

  // Inline inputs
  const [newTodoText, setNewTodoText] = useState("");
  const [newTodoCat, setNewTodoCat] = useState("Research");
  const [newQuestionText, setNewQuestionText] = useState("");
  const [newThesisInputs, setNewThesisInputs] = useState({
    main_reasons: "",
    trust: "",
    worry: "",
    watch: "",
    bear_case: "",
    rebuttal: "",
  });

  // Inline edit state for thesis items
  const [editingThesis, setEditingThesis] = useState<{
    field: "trust" | "worry" | "watch" | "main_reasons";
    index: number;
    value: string;
  } | null>(null);
  const [editingShort, setEditingShort] = useState<{
    index: number;
    bear_case: string;
    rebuttal: string;
  } | null>(null);

  // Quarterly form state
  const [qPeriod, setQPeriod] = useState("2026 Q3");
  const [qDocType, setQDocType] = useState<
    "10-Q" | "10-K" | "8-K" | "earnings_call"
  >("earnings_call");
  const [qSourceUrl, setQSourceUrl] = useState("");
  const [qRawText, setQRawText] = useState("");
  const [qSubmitting, setQSubmitting] = useState(false);
  const [qError, setQError] = useState("");

  const activeNote =
    notes.find((n) => n.id === activeNoteId) || notes[0] || null;
  const activeUndoHistory = activeNote ? undoStack[activeNote.id] || [] : [];

  function flashSaved(msg = "저장 완료") {
    setSaveMessage(msg);
    setTimeout(() => setSaveMessage(""), 2500);
  }

  async function refreshNews() {
    setLoadingNews(true);
    try {
      const res = await fetch(
        `/api/news?ticker=${encodeURIComponent(stock.ticker)}&limit=12`
      );
      if (res.ok) {
        const data = await res.json();
        setNewsList(data.items || []);
        setNewsFetchedOnce(true);
      }
    } finally {
      setLoadingNews(false);
    }
  }

  async function refreshSaAnalysis() {
    setLoadingSa(true);
    try {
      const res = await fetch(
        `/api/stocks/${encodeURIComponent(stock.ticker)}/seeking-alpha`
      );
      if (res.ok) {
        const data = await res.json();
        setSaArticles(data.items || []);
        if (data.symbol_url) setSaSymbolUrl(data.symbol_url);
        setSaFetchedOnce(true);
      }
    } finally {
      setLoadingSa(false);
    }
  }

  // Auto-fetch live news if user opens News tab and DB has 0 items (fixes ADBE empty news)
  useEffect(() => {
    if (tab === "news" && !newsFetchedOnce && !loadingNews) {
      void refreshNews();
    }
    if (tab === "sa_analysis" && !saFetchedOnce && !loadingSa) {
      void refreshSaAnalysis();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function persistPatch(patch: Partial<StockRecord>, label = "저장 완료") {
    setSaving(true);
    setSaveMessage("");
    try {
      const res = await fetch(`/api/stocks/${stock.ticker}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const { stock: updated } = await res.json();
        setStock((prev) => ({
          ...updated,
          metrics: prev.metrics,
          quarterly_updates: prev.quarterly_updates,
          notes: prev.notes,
          documents: prev.documents,
          source_links_json: prev.source_links_json,
        }));
        flashSaved(label);
      }
    } finally {
      setSaving(false);
    }
  }

  // Multi-note handlers
  function pushUndo(noteId: string, prevContent: string) {
    setUndoStack((prev) => ({
      ...prev,
      [noteId]: [...(prev[noteId] || []).slice(-19), prevContent],
    }));
  }

  function handleUndoNote() {
    if (!activeNote) return;
    const stack = undoStack[activeNote.id] || [];
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1];
    setUndoStack((prev) => ({
      ...prev,
      [activeNote.id]: stack.slice(0, -1),
    }));
    setNotes((prev) =>
      prev.map((n) =>
        n.id === activeNote.id ? { ...n, content_md: previous } : n
      )
    );
  }

  function handleInsertTemplate() {
    if (!activeNote) return;
    pushUndo(activeNote.id, activeNote.content_md);
    const nextContent = activeNote.content_md.trim()
      ? `${activeNote.content_md}\n\n${NOTION_TEMPLATE_MD}`
      : NOTION_TEMPLATE_MD;
    setNotes((prev) =>
      prev.map((n) =>
        n.id === activeNote.id ? { ...n, content_md: nextContent } : n
      )
    );
  }

  async function handleCreateNote(e: React.FormEvent) {
    e.preventDefault();
    const title = newNoteTitle.trim() || `리서치 노트 #${notes.length + 1}`;
    setSaving(true);
    try {
      const res = await fetch(`/api/stocks/${stock.ticker}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content_md: "" }),
      });
      if (res.ok) {
        const { note } = await res.json();
        setNotes((prev) => [...prev.filter((n) => n.id !== "legacy-default" || n.content_md.trim()), note]);
        setActiveNoteId(note.id);
        setNewNoteTitle("");
        flashSaved("새 노트 생성");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveActiveNote() {
    if (!activeNote) return;
    setSaving(true);
    try {
      if (activeNote.id === "legacy-default") {
        // Create real row in stock_notes and also sync research_notes_md
        const res = await fetch(`/api/stocks/${stock.ticker}/notes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: activeNote.title,
            content_md: activeNote.content_md,
          }),
        });
        if (res.ok) {
          const { note } = await res.json();
          setNotes((prev) =>
            prev.map((n) => (n.id === "legacy-default" ? note : n))
          );
          setActiveNoteId(note.id);
          flashSaved("노트 저장 완료");
        }
      } else {
        const res = await fetch(`/api/stocks/${stock.ticker}/notes`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: activeNote.id,
            title: activeNote.title,
            content_md: activeNote.content_md,
          }),
        });
        if (res.ok) {
          flashSaved("노트 저장 완료");
        }
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteNote(id: string) {
    if (notes.length <= 1) return;
    if (id !== "legacy-default") {
      await fetch(`/api/stocks/${stock.ticker}/notes?id=${id}`, {
        method: "DELETE",
      });
    }
    const remaining = notes.filter((n) => n.id !== id);
    setNotes(remaining);
    if (activeNoteId === id && remaining[0]) {
      setActiveNoteId(remaining[0].id);
    }
    flashSaved("노트 삭제됨");
  }

  // Thesis handlers
  function updateThesisList(
    field: "main_reasons" | "trust" | "worry" | "watch",
    nextList: string[]
  ) {
    const nextThesis: ThesisData = { ...stock.thesis_json, [field]: nextList };
    setStock({ ...stock, thesis_json: nextThesis });
    void persistPatch({ thesis_json: nextThesis });
  }

  function addThesisItem(field: "main_reasons" | "trust" | "worry" | "watch") {
    const val = newThesisInputs[field].trim();
    if (!val) return;
    updateThesisList(field, [...(stock.thesis_json[field] || []), val]);
    setNewThesisInputs({ ...newThesisInputs, [field]: "" });
  }

  function addShortThesis() {
    const bear = newThesisInputs.bear_case.trim();
    const reb = newThesisInputs.rebuttal.trim();
    if (!bear) return;
    const nextThesis: ThesisData = {
      ...stock.thesis_json,
      short_thesis: [
        ...(stock.thesis_json.short_thesis || []),
        { bear_case: bear, rebuttal: reb },
      ],
    };
    setStock({ ...stock, thesis_json: nextThesis });
    setNewThesisInputs({ ...newThesisInputs, bear_case: "", rebuttal: "" });
    void persistPatch({ thesis_json: nextThesis });
  }

  function removeShortThesis(idx: number) {
    const next = stock.thesis_json.short_thesis.filter((_, i) => i !== idx);
    const nextThesis: ThesisData = { ...stock.thesis_json, short_thesis: next };
    setStock({ ...stock, thesis_json: nextThesis });
    if (editingShort?.index === idx) setEditingShort(null);
    void persistPatch({ thesis_json: nextThesis });
  }

  function saveEditedThesisItem() {
    if (!editingThesis) return;
    const trimmed = editingThesis.value.trim();
    if (!trimmed) return;
    const list = [...(stock.thesis_json[editingThesis.field] || [])];
    list[editingThesis.index] = trimmed;
    updateThesisList(editingThesis.field, list);
    setEditingThesis(null);
  }

  function saveEditedShortThesis() {
    if (!editingShort) return;
    const bear = editingShort.bear_case.trim();
    if (!bear) return;
    const next = (stock.thesis_json.short_thesis || []).map((item, idx) =>
      idx === editingShort.index
        ? { bear_case: bear, rebuttal: editingShort.rebuttal.trim() }
        : item
    );
    const nextThesis: ThesisData = { ...stock.thesis_json, short_thesis: next };
    setStock({ ...stock, thesis_json: nextThesis });
    setEditingShort(null);
    void persistPatch({ thesis_json: nextThesis }, "투자논거 업데이트 완료");
  }

  // Todo & Question handlers
  function addTodo(e: React.FormEvent) {
    e.preventDefault();
    if (!newTodoText.trim()) return;
    const next: StockTodo[] = [
      ...stock.todos,
      {
        id: crypto.randomUUID(),
        title: newTodoText.trim(),
        is_done: false,
        category: newTodoCat,
      },
    ];
    setStock({ ...stock, todos: next });
    setNewTodoText("");
    void persistPatch({ todos: next });
  }

  function toggleTodo(id: string) {
    const next = stock.todos.map((t) =>
      t.id === id ? { ...t, is_done: !t.is_done } : t
    );
    setStock({ ...stock, todos: next });
    void persistPatch({ todos: next });
  }

  function deleteTodo(id: string) {
    const next = stock.todos.filter((t) => t.id !== id);
    setStock({ ...stock, todos: next });
    void persistPatch({ todos: next });
  }

  function addQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!newQuestionText.trim()) return;
    const next: StockQuestion[] = [
      ...stock.questions,
      {
        id: crypto.randomUUID(),
        question: newQuestionText.trim(),
        status: "open",
        latest_answer: "",
        source_quarter: "",
      },
    ];
    setStock({ ...stock, questions: next });
    setNewQuestionText("");
    void persistPatch({ questions: next });
  }

  function updateQuestion(id: string, patch: Partial<StockQuestion>) {
    const next = stock.questions.map((q) =>
      q.id === id ? { ...q, ...patch } : q
    );
    setStock({ ...stock, questions: next });
    void persistPatch({ questions: next });
  }

  function deleteQuestion(id: string) {
    const next = stock.questions.filter((q) => q.id !== id);
    setStock({ ...stock, questions: next });
    void persistPatch({ questions: next });
  }

  async function submitQuarterly(runAi: boolean) {
    if (!qPeriod.trim() || !qRawText.trim()) {
      setQError("분기와 원문(또는 핵심 메모)을 입력해 주세요.");
      return;
    }
    setQSubmitting(true);
    setQError("");
    try {
      const res = await fetch(`/api/stocks/${stock.ticker}/quarterly`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          period: qPeriod.trim(),
          doc_type: qDocType,
          source_url: qSourceUrl.trim(),
          raw_text: qRawText.trim(),
          core_summary_md: runAi ? "" : qRawText.trim(),
          run_ai: runAi,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQError(data.error || "저장에 실패했습니다.");
        return;
      }
      const created: QuarterlyUpdate = data.update;
      setStock((prev) => ({
        ...prev,
        quarterly_updates: [
          created,
          ...(prev.quarterly_updates || []).filter((x) => x.id !== created.id),
        ],
      }));
      setQRawText("");
      setQSourceUrl("");
      flashSaved(runAi ? "Claude 논거 대조 완료" : "분기 로그 저장 완료");
    } finally {
      setQSubmitting(false);
    }
  }

  const totalShares = holdings.reduce((acc, h) => acc + h.shares, 0);
  const totalValue = holdings.reduce((acc, h) => acc + h.market_value, 0);
  const totalCost = holdings.reduce(
    (acc, h) => acc + (h.avg_cost != null ? h.avg_cost * h.shares : 0),
    0
  );
  const weightedAvgCost =
    totalShares > 0 && totalCost > 0 ? totalCost / totalShares : null;
  const unrealizedReturnPct =
    totalCost > 0 ? ((totalValue - totalCost) / totalCost) * 100 : null;
  const stockTrades = transactions.filter(
    (t) => t.tx_type === "BUY" || t.tx_type === "SELL"
  );
  const openTodoCount = stock.todos.filter((t) => !t.is_done).length;
  const openQuestionCount = stock.questions.filter(
    (q) => q.status !== "answered"
  ).length;
  const m = stock.metrics;

  return (
    <div className="space-y-5">
      {/* Breadcrumb & Save status */}
      <div className="flex items-center justify-between">
        <Link
          href="/stocks"
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          보유 · 관심종목으로 돌아가기
        </Link>
        <div className="flex items-center gap-2 text-xs">
          {saving && <span className="text-slate-400">저장 중...</span>}
          {saveMessage && (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              {saveMessage}
            </span>
          )}
        </div>
      </div>

      {/* Header Card */}
      <section className="rounded-xl border card-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                {stock.ticker}
              </h1>
              <span className="text-base text-slate-600 dark:text-slate-300">
                {stock.name}
              </span>
              <select
                value={stock.status}
                onChange={(e) =>
                  void persistPatch({ status: e.target.value as StockStatus })
                }
                className="rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-2.5 py-1 text-xs text-emerald-700 dark:text-emerald-300 font-medium focus:border-emerald-500 focus:outline-none"
              >
                <option value="Holding">Holding</option>
                <option value="In Research">In Research</option>
                <option value="Not started">Not started</option>
                <option value="Sold">Sold</option>
              </select>
              <Link
                href={`/charts?ticker=${encodeURIComponent(stock.ticker)}&preset=${encodeURIComponent("4지표 비교")}`}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/20 transition-colors"
              >
                4지표 비교 차트 ↗
              </Link>
              <button
                onClick={() => void handleQuickAddToWatchlist()}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                {wlAddedMsg || "워치리스트 추가"}
              </button>
              <button
                onClick={() => setAlertModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                알림 설정
              </button>
            </div>
            {stock.one_liner && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {stock.one_liner}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
              {stock.industry && (
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {stock.industry}
                </span>
              )}
              {stock.tags.map((tg) => (
                <span
                  key={tg}
                  className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400"
                >
                  #{tg}
                </span>
              ))}
              <a
                href={`https://www.sec.gov/edgar/search/#/entityName=${encodeURIComponent(
                  stock.ticker
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-300 ml-1"
              >
                SEC EDGAR <ArrowUpRight className="w-3 h-3" />
              </a>
              <a
                href={`https://roic.ai/quote/${stock.ticker}/transcripts`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-300"
              >
                roic.ai 어닝콜 <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="flex items-center gap-6">
            {totalShares > 0 && (
              <div className="text-right border-r border-slate-200 dark:border-slate-800 pr-5">
                <div className="text-[11px] text-slate-500">내 보유 현황</div>
                <div className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-300">
                  {privacyMode ? "••••" : formatCurrency(totalValue)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {totalShares.toLocaleString(undefined, {
                    maximumFractionDigits: 3,
                  })}
                  주
                  {weightedAvgCost != null && !privacyMode && (
                    <> · 평단 ${weightedAvgCost.toFixed(2)}</>
                  )}
                </div>
                {unrealizedReturnPct != null && (
                  <div
                    className={`text-[11px] font-semibold tabular-nums ${
                      unrealizedReturnPct >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {unrealizedReturnPct >= 0 ? "+" : ""}
                    {unrealizedReturnPct.toFixed(1)}%
                  </div>
                )}
              </div>
            )}
            <div className="text-right">
              {businessOwnerMode ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300 font-semibold">
                  오너 모드 (주가 숨김)
                </div>
              ) : (
                <>
                  <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(m?.price)}
                  </div>
                  <div className="text-xs tabular-nums text-slate-500">
                    {m?.change_pct != null && (
                      <span
                        className={
                          m.change_pct >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }
                      >
                        {formatPct(m.change_pct, true)}
                      </span>
                    )}
                    {m?.market_cap != null && (
                      <span className="ml-2 text-slate-500">
                        시총 {formatMarketCap(m.market_cap)}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Core Fundamentals Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mt-5 pt-4 border-t border-slate-200 dark:border-slate-800/80">
          {[
            { label: "ROIC", value: formatPct(m?.roic), sub: "SEC 공식 산출" },
            {
              label: "FCF Yield",
              value: businessOwnerMode ? "—" : formatPct(m?.fcf_yield),
              sub: "FCF / 시가총액",
            },
            {
              label: "Forward P/E",
              value: businessOwnerMode ? "—" : formatMultiple(m?.forward_pe),
              sub: "선행 PER",
            },
            {
              label: "EV / EBIT",
              value: businessOwnerMode ? "—" : formatMultiple(m?.ev_ebit),
              sub: "기업가치 배수",
            },
            {
              label: "Operating Margin",
              value: formatPct(m?.operating_margin),
              sub: "영업이익률",
            },
            {
              label: "52주 범위",
              value: businessOwnerMode ? "오너 모드" :
                m?.low_52w != null && m?.high_52w != null
                  ? `$${m.low_52w.toFixed(0)} ~ $${m.high_52w.toFixed(0)}`
                  : "-",
              sub: m?.data_source || "동기화 대기",
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-lg border subtle-surface p-3"
            >
              <div className="text-[11px] text-slate-500">{card.label}</div>
              <div className="text-base font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {card.value}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">{card.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* My Trade History Strip (when Fidelity BUY/SELL records exist for this ticker) */}
      {(holdings.length > 0 || stockTrades.length > 0) && (
        <section className="rounded-xl border card-surface p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">
              내 계좌 보유 · 매수/매도 이력 ({holdings.length}개 계좌 · 매매 {stockTrades.length}건)
            </span>
            <Link
              href="/accounts"
              className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              전체 계좌/거래내역 보기 →
            </Link>
          </div>
          {holdings.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {holdings.map((h) => {
                const ret =
                  h.avg_cost != null && h.avg_cost > 0 && h.market_price != null
                    ? ((h.market_price - h.avg_cost) / h.avg_cost) * 100
                    : null;
                return (
                  <div
                    key={h.id}
                    className="rounded-lg border subtle-surface px-3 py-1.5 text-[11px] flex items-center gap-2 tabular-nums"
                  >
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {h.account_name || h.broker_name}
                    </span>
                    <span className="text-slate-500">
                      {h.shares.toLocaleString(undefined, { maximumFractionDigits: 3 })}주
                    </span>
                    {h.avg_cost != null && (
                      <span className="text-slate-600 dark:text-slate-300">
                        평단 ${h.avg_cost.toFixed(2)}
                      </span>
                    )}
                    {ret != null && (
                      <span
                        className={`font-semibold ${
                          ret >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {ret >= 0 ? "+" : ""}
                        {ret.toFixed(1)}%
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {stockTrades.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {stockTrades.slice(0, 8).map((tx) => (
                <span
                  key={tx.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 subtle-surface text-[11px] tabular-nums"
                >
                  <span className="text-slate-500">{tx.trade_date}</span>
                  <span
                    className={`font-semibold ${
                      tx.tx_type === "BUY"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {tx.tx_type}
                  </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {tx.units.toLocaleString(undefined, { maximumFractionDigits: 3 })}주
                    {tx.price != null ? ` @ $${tx.price.toFixed(2)}` : ""}
                  </span>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5-Year Financials + Insider Trading + Institutional Ownership Strip */}
      <StockAnalyticsStrip
        ticker={stock.ticker}
        initialHistory={stock.metrics?.history_json}
      />

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { key: "thesis" as TabKey, label: "투자논거 · Watch", icon: Target },
          {
            key: "valuation" as TabKey,
            label: "밸류에이션 · DCF",
            icon: Calculator,
          },
          {
            key: "peers" as TabKey,
            label: "경쟁사 · ProTips",
            icon: GitCompare,
          },
          {
            key: "notes" as TabKey,
            label: `리서치 노트 (${notes.length})`,
            icon: BookOpen,
          },
          {
            key: "todo" as TabKey,
            label: `할 일 · 질문 (${openTodoCount + openQuestionCount})`,
            icon: CheckSquare,
          },
          {
            key: "sources" as TabKey,
            label: "공시자료 · NotebookLM 소스",
            icon: FolderOpen,
          },
          {
            key: "quarterly" as TabKey,
            label: `분기 요약 (${stock.quarterly_updates?.length || 0})`,
            icon: FileText,
          },
          {
            key: "news" as TabKey,
            label: `뉴스 (${newsList.length})`,
            icon: Newspaper,
          },
          {
            key: "sa_analysis" as TabKey,
            label:
              saFetchedOnce
                ? `SA Analysis (${saArticles.filter((a) => a.kind === "analysis").length})`
                : "SA Analysis",
            icon: MessageSquareText,
          },
          {
            key: "reports" as TabKey,
            label: "리포트 · Substack",
            icon: Sparkles,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tab === item.key
                  ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/40"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Thesis & Trust/Worry/Watch */}
      {tab === "thesis" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {(
              [
                {
                  key: "trust",
                  title: "Trust (핵심 확신 3가지)",
                  accent: "text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
                  placeholder: "예: 압도적인 네트워크 효과",
                },
                {
                  key: "worry",
                  title: "Worry (핵심 리스크 3가지)",
                  accent: "text-rose-600 dark:text-rose-400 border-rose-500/30",
                  placeholder: "예: AI CapEx 급증으로 인한 감가상각 부담",
                },
                {
                  key: "watch",
                  title: "Watch (모니터링 트리거 3가지)",
                  accent: "text-amber-600 dark:text-amber-300 border-amber-500/30",
                  placeholder: "예: 영업마진 30% 유지 여부",
                },
              ] as const
            ).map((col) => (
              <div
                key={col.key}
                className="rounded-xl border card-surface p-4 flex flex-col"
              >
                <h3
                  className={`text-xs font-semibold pb-2 mb-3 border-b ${col.accent}`}
                >
                  {col.title}
                </h3>
                <ul className="space-y-2 flex-1">
                  {(stock.thesis_json[col.key] || []).map((item, idx) => {
                    const isEditing =
                      editingThesis?.field === col.key &&
                      editingThesis.index === idx;
                    return (
                      <li
                        key={idx}
                        className="rounded-lg subtle-surface border px-3 py-2 text-xs text-slate-800 dark:text-slate-200"
                      >
                        {isEditing ? (
                          <div className="space-y-2">
                            <textarea
                              value={editingThesis.value}
                              onChange={(e) =>
                                setEditingThesis({
                                  ...editingThesis,
                                  value: e.target.value,
                                })
                              }
                              onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                  e.preventDefault();
                                  saveEditedThesisItem();
                                } else if (e.key === "Escape") {
                                  setEditingThesis(null);
                                }
                              }}
                              rows={3}
                              autoFocus
                              className="w-full rounded-md border border-emerald-500/60 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setEditingThesis(null)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                              >
                                <X className="w-3 h-3" /> 취소
                              </button>
                              <button
                                onClick={saveEditedThesisItem}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                              >
                                <Check className="w-3 h-3" /> 업데이트
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <span className="whitespace-pre-wrap leading-relaxed">
                              {item}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() =>
                                  setEditingThesis({
                                    field: col.key,
                                    index: idx,
                                    value: item,
                                  })
                                }
                                title="수정"
                                className="text-slate-400 hover:text-emerald-500 cursor-pointer p-0.5"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  updateThesisList(
                                    col.key,
                                    stock.thesis_json[col.key].filter(
                                      (_, i) => i !== idx
                                    )
                                  )
                                }
                                title="삭제"
                                className="text-slate-400 hover:text-rose-500 cursor-pointer p-0.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="flex gap-1.5 mt-3">
                  <input
                    value={newThesisInputs[col.key]}
                    onChange={(e) =>
                      setNewThesisInputs({
                        ...newThesisInputs,
                        [col.key]: e.target.value,
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addThesisItem(col.key);
                      }
                    }}
                    placeholder={col.placeholder}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    onClick={() => addThesisItem(col.key)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border card-surface p-4">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white mb-3">
                3 Main Reasons (핵심 투자 근거)
              </h3>
              <div className="space-y-2">
                {(stock.thesis_json.main_reasons || []).map((r, i) => {
                  const isEditing =
                    editingThesis?.field === "main_reasons" &&
                    editingThesis.index === i;
                  return (
                    <div
                      key={i}
                      className="rounded-lg subtle-surface border px-3 py-2.5 text-xs text-slate-800 dark:text-slate-200"
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            value={editingThesis.value}
                            onChange={(e) =>
                              setEditingThesis({
                                ...editingThesis,
                                value: e.target.value,
                              })
                            }
                            onKeyDown={(e) => {
                              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                e.preventDefault();
                                saveEditedThesisItem();
                              } else if (e.key === "Escape") {
                                setEditingThesis(null);
                              }
                            }}
                            rows={3}
                            autoFocus
                            className="w-full rounded-md border border-emerald-500/60 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setEditingThesis(null)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 cursor-pointer"
                            >
                              <X className="w-3 h-3" /> 취소
                            </button>
                            <button
                              onClick={saveEditedThesisItem}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                            >
                              <Check className="w-3 h-3" /> 업데이트
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <span className="whitespace-pre-wrap leading-relaxed">
                            <strong className="text-emerald-600 dark:text-emerald-400 mr-1.5">
                              #{i + 1}
                            </strong>
                            {r}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() =>
                                setEditingThesis({
                                  field: "main_reasons",
                                  index: i,
                                  value: r,
                                })
                              }
                              title="수정"
                              className="text-slate-400 hover:text-emerald-500 cursor-pointer p-0.5"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() =>
                                updateThesisList(
                                  "main_reasons",
                                  stock.thesis_json.main_reasons.filter(
                                    (_, idx) => idx !== i
                                  )
                                )
                              }
                              title="삭제"
                              className="text-slate-400 hover:text-rose-500 cursor-pointer p-0.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-1.5 mt-3">
                <input
                  value={newThesisInputs.main_reasons}
                  onChange={(e) =>
                    setNewThesisInputs({
                      ...newThesisInputs,
                      main_reasons: e.target.value,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addThesisItem("main_reasons");
                    }
                  }}
                  placeholder="핵심 투자 근거 추가..."
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <button
                  onClick={() => addThesisItem("main_reasons")}
                  className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs cursor-pointer"
                >
                  추가
                </button>
              </div>
            </div>

            <div className="rounded-xl border card-surface p-4">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
                Short Thesis &amp; Rebuttal (반대 논거와 내 반박)
              </h3>
              <div className="space-y-2.5">
                {(stock.thesis_json.short_thesis || []).map((st, i) => {
                  const isEditing = editingShort?.index === i;
                  return (
                    <div
                      key={i}
                      className="rounded-lg subtle-surface border p-3 text-xs space-y-1.5"
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <div>
                            <label className="block text-[10px] text-rose-500 font-medium mb-1">
                              반대 논거 #{i + 1}
                            </label>
                            <textarea
                              value={editingShort.bear_case}
                              onChange={(e) =>
                                setEditingShort({
                                  ...editingShort,
                                  bear_case: e.target.value,
                                })
                              }
                              rows={2}
                              autoFocus
                              className="w-full rounded-md border border-rose-500/50 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-emerald-600 dark:text-emerald-400 font-medium mb-1">
                              내 반박
                            </label>
                            <textarea
                              value={editingShort.rebuttal}
                              onChange={(e) =>
                                setEditingShort({
                                  ...editingShort,
                                  rebuttal: e.target.value,
                                })
                              }
                              onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                  e.preventDefault();
                                  saveEditedShortThesis();
                                } else if (e.key === "Escape") {
                                  setEditingShort(null);
                                }
                              }}
                              rows={2}
                              className="w-full rounded-md border border-emerald-500/50 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setEditingShort(null)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 cursor-pointer"
                            >
                              <X className="w-3 h-3" /> 취소
                            </button>
                            <button
                              onClick={saveEditedShortThesis}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                            >
                              <Check className="w-3 h-3" /> 업데이트
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-rose-600 dark:text-rose-300 font-medium whitespace-pre-wrap">
                              반대 #{i + 1}: {st.bear_case}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() =>
                                  setEditingShort({
                                    index: i,
                                    bear_case: st.bear_case,
                                    rebuttal: st.rebuttal || "",
                                  })
                                }
                                title="수정"
                                className="text-slate-400 hover:text-emerald-500 cursor-pointer p-0.5"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => removeShortThesis(i)}
                                title="삭제"
                                className="text-slate-400 hover:text-rose-500 cursor-pointer p-0.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          {st.rebuttal && (
                            <p className="text-slate-700 dark:text-slate-300 pl-2 border-l-2 border-emerald-500/40 whitespace-pre-wrap">
                              반박: {st.rebuttal}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 space-y-1.5">
                <input
                  value={newThesisInputs.bear_case}
                  onChange={(e) =>
                    setNewThesisInputs({
                      ...newThesisInputs,
                      bear_case: e.target.value,
                    })
                  }
                  placeholder="숏/반대 논거 입력..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <div className="flex gap-1.5">
                  <input
                    value={newThesisInputs.rebuttal}
                    onChange={(e) =>
                      setNewThesisInputs({
                        ...newThesisInputs,
                        rebuttal: e.target.value,
                      })
                    }
                    placeholder="내 반박 입력..."
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    onClick={addShortThesis}
                    className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs cursor-pointer"
                  >
                    추가
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Multi-Note Research Workspace with Template + Undo (Ctrl+Z) */}
      {tab === "notes" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Notes List Sidebar */}
          <div className="lg:col-span-3 rounded-xl border card-surface p-4 space-y-3 h-fit">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              노트 목록 ({notes.length})
            </h3>
            <form onSubmit={handleCreateNote} className="flex gap-1.5">
              <input
                value={newNoteTitle}
                onChange={(e) => setNewNoteTitle(e.target.value)}
                placeholder="새 노트 제목..."
                className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                title="새 노트 추가"
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>

            <div className="space-y-1">
              {notes.map((n) => (
                <div
                  key={n.id}
                  onClick={() => setActiveNoteId(n.id)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                    activeNote?.id === n.id
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium border border-emerald-500/30"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 border border-transparent"
                  }`}
                >
                  <span className="truncate">{n.title}</span>
                  {notes.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteNote(n.id);
                      }}
                      className="text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Right: Active Note Editor */}
          <div className="lg:col-span-9 rounded-xl border card-surface p-5 space-y-3">
            {activeNote && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    value={activeNote.title}
                    onChange={(e) =>
                      setNotes((prev) =>
                        prev.map((n) =>
                          n.id === activeNote.id
                            ? { ...n, title: e.target.value }
                            : n
                        )
                      )
                    }
                    className="flex-1 min-w-[200px] text-sm font-bold bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-emerald-500 focus:outline-none text-slate-900 dark:text-white pb-0.5"
                  />

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleInsertTemplate}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      리서치 템플릿 채우기
                    </button>

                    <button
                      type="button"
                      onClick={handleUndoNote}
                      disabled={activeUndoHistory.length === 0}
                      title="되돌리기 (Ctrl+Z / Cmd+Z)"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      되돌리기 ({activeUndoHistory.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSaveActiveNote()}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      노트 저장
                    </button>
                  </div>
                </div>

                <textarea
                  value={activeNote.content_md}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
                      if (activeUndoHistory.length > 0) {
                        e.preventDefault();
                        handleUndoNote();
                      }
                    }
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (Math.abs(nextVal.length - activeNote.content_md.length) > 15) {
                      pushUndo(activeNote.id, activeNote.content_md);
                    }
                    setNotes((prev) =>
                      prev.map((n) =>
                        n.id === activeNote.id ? { ...n, content_md: nextVal } : n
                      )
                    );
                  }}
                  rows={22}
                  placeholder="비즈니스 모델, 산업 구조, 경쟁사, 경영진, 재무 분석, 밸류에이션 노트를 자유롭게 기록하세요... (템플릿 채우기 후 되돌리기 / Ctrl+Z 지원)"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 subtle-surface p-4 text-xs leading-relaxed text-slate-900 dark:text-slate-200 font-mono focus:border-emerald-500 focus:outline-none"
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Research To-Do & Open Questions */}
      {tab === "todo" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border card-surface p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
              더 리서치해야 하는 부분 (Research To-Do)
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              아직 확인 못 한 산업·경쟁사·재무 체크리스트
            </p>
            <form onSubmit={addTodo} className="flex gap-2 mb-4">
              <select
                value={newTodoCat}
                onChange={(e) => setNewTodoCat(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface px-2 py-1.5 text-xs text-slate-700 dark:text-slate-300"
              >
                <option value="Research">리서치</option>
                <option value="Financials">재무</option>
                <option value="Moat">해자</option>
                <option value="Management">경영진</option>
                <option value="Valuation">밸류</option>
              </select>
              <input
                value={newTodoText}
                onChange={(e) => setNewTodoText(e.target.value)}
                placeholder="추가로 조사할 항목 입력..."
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                추가
              </button>
            </form>
            <div className="space-y-2">
              {stock.todos.length === 0 && (
                <p className="text-xs text-slate-500 py-4 text-center">
                  등록된 리서치 할 일이 없습니다.
                </p>
              )}
              {stock.todos.map((td) => (
                <div
                  key={td.id}
                  className="flex items-start justify-between gap-2 rounded-lg border subtle-surface px-3 py-2.5"
                >
                  <button
                    onClick={() => toggleTodo(td.id)}
                    className="flex items-start gap-2 text-left text-xs flex-1 cursor-pointer"
                  >
                    {td.is_done ? (
                      <CheckSquare className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <span
                      className={
                        td.is_done
                          ? "line-through text-slate-400"
                          : "text-slate-800 dark:text-slate-200"
                      }
                    >
                      {td.title}
                    </span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                      {td.category}
                    </span>
                    <button
                      onClick={() => deleteTodo(td.id)}
                      className="text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border card-surface p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1 flex items-center gap-1.5">
              <HelpCircle className="w-4 h-4 text-amber-500" />
              핵심 질문 (어닝콜 추적 대상)
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              분기 10-Q/어닝콜 분석 시 AI가 이 질문들에 대한 답변·회피 여부를 자동
              체크합니다.
            </p>
            <form onSubmit={addQuestion} className="flex gap-2 mb-4">
              <input
                value={newQuestionText}
                onChange={(e) => setNewQuestionText(e.target.value)}
                placeholder="경영진에게 확인하고 싶은 핵심 질문..."
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                추가
              </button>
            </form>
            <div className="space-y-3">
              {stock.questions.length === 0 && (
                <p className="text-xs text-slate-500 py-4 text-center">
                  등록된 질문이 없습니다.
                </p>
              )}
              {stock.questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-lg border subtle-surface p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Q. {q.question}
                    </p>
                    <button
                      onClick={() => deleteQuestion(q.id)}
                      className="text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={q.status}
                      onChange={(e) =>
                        updateQuestion(q.id, {
                          status: e.target.value as StockQuestion["status"],
                        })
                      }
                      className="rounded border border-slate-300 dark:border-slate-700 card-surface px-2 py-0.5 text-[11px] text-slate-800 dark:text-slate-200"
                    >
                      <option value="open">미해결</option>
                      <option value="dodged">경영진 회피</option>
                      <option value="answered">답변 확인</option>
                    </select>
                    <input
                      value={q.latest_answer}
                      onChange={(e) =>
                        updateQuestion(q.id, { latest_answer: e.target.value })
                      }
                      placeholder="확인된 답변 또는 어닝콜 메모..."
                      className="flex-1 rounded border border-slate-200 dark:border-slate-800 card-surface px-2 py-0.5 text-[11px] text-slate-800 dark:text-slate-300"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Filings Upload Archive + NotebookLM Source Links */}
      {tab === "sources" && (
        <FilingsAndSourcesTab
          ticker={stock.ticker}
          initialDocuments={stock.documents || []}
          initialSources={stock.source_links_json || null}
        />
      )}

      {/* TAB 6: Quarterly 10-Q / Earnings Call Log */}
      {tab === "quarterly" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 rounded-xl border card-surface p-5 space-y-3 h-fit">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                10-Q · 어닝콜 등록 및 논거 대조
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              어닝콜 트랜스크립트나 10-Q 핵심 구간을 붙여넣으면 Claude가 내 Trust /
              Worry / Watch 및 Open Questions와 비교해 달라진 사실만 DB에 저장합니다.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  분기
                </label>
                <input
                  value={qPeriod}
                  onChange={(e) => setQPeriod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  문서 종류
                </label>
                <select
                  value={qDocType}
                  onChange={(e) =>
                    setQDocType(
                      e.target.value as "10-Q" | "10-K" | "8-K" | "earnings_call"
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="earnings_call">어닝콜 트랜스크립트</option>
                  <option value="10-Q">10-Q 분기보고서</option>
                  <option value="10-K">10-K 사업보고서</option>
                  <option value="8-K">8-K 실적 보도자료</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                원문 링크 (선택)
              </label>
              <input
                value={qSourceUrl}
                onChange={(e) => setQSourceUrl(e.target.value)}
                placeholder="https://www.sec.gov/..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                원문 텍스트 또는 직접 요약
              </label>
              <textarea
                value={qRawText}
                onChange={(e) => setQRawText(e.target.value)}
                rows={8}
                placeholder="10-Q MD&A, 8-K 실적 발표, 어닝콜 Q&A 원문을 붙여넣으세요..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface p-2.5 text-xs text-slate-900 dark:text-slate-200"
              />
            </div>
            {qError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                {qError}
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                onClick={() => void submitQuarterly(true)}
                disabled={qSubmitting}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {qSubmitting ? "분석 중..." : "Claude 논거 대조 요약"}
              </button>
              <button
                onClick={() => void submitQuarterly(false)}
                disabled={qSubmitting}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs cursor-pointer"
              >
                직접 저장
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            {(stock.quarterly_updates || []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 card-surface p-8 text-center text-xs text-slate-500">
                아직 저장된 분기 10-Q · 어닝콜 요약이 없습니다.
              </div>
            ) : (
              (stock.quarterly_updates || []).map((u) => (
                <div
                  key={u.id}
                  className="rounded-xl border card-surface p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {u.period}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {u.doc_type}
                      </span>
                      <span className="text-xs text-slate-500">{u.filed_date}</span>
                    </div>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-medium">
                      투자논거: {u.thesis_impact_json?.verdict || "유지"}
                    </span>
                  </div>
                  <div className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed subtle-surface rounded-lg p-3 border">
                    {u.core_summary_md}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 7: Live Ticker News with Auto-fetch & Refresh */}
      {tab === "news" && (
        <div className="rounded-xl border card-surface p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {stock.ticker} 최신 뉴스
            </h3>
            <button
              onClick={() => void refreshNews()}
              disabled={loadingNews}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingNews ? "animate-spin" : ""}`}
              />
              {loadingNews ? "가져오는 중..." : "뉴스 새로고침"}
            </button>
          </div>

          {loadingNews && newsList.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              {stock.ticker} 최신 뉴스를 불러오는 중...
            </p>
          ) : newsList.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              가져올 최신 뉴스가 없습니다. 새로고침을 눌러 다시 확인해 보세요.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {newsList.map((item, idx) => (
                <a
                  key={`${item.url}-${idx}`}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start justify-between gap-3 py-3 hover:bg-slate-100/70 dark:hover:bg-slate-800/30 px-2 -mx-2 rounded-lg transition-colors"
                >
                  <div>
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-200">
                      {item.title}
                    </div>
                    {item.summary && (
                      <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                        {item.summary}
                      </p>
                    )}
                    <div className="text-[11px] text-slate-400 mt-1">
                      {item.source} · {formatRelativeDate(item.published_at)}
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      {/* TAB 8: Seeking Alpha Analysis & Transcripts */}
      {tab === "sa_analysis" && (
        <div className="rounded-xl border card-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {stock.ticker} Seeking Alpha Analysis
              </h3>
              <p className="text-[11px] text-slate-500">
                Seeking Alpha 공식 피드에서 가져온 애널리스트·투자자 분석 글입니다. 클릭 시 유료 계정 브라우저에서 바로 원문이 열립니다.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
                <button
                  onClick={() => setSaFilter("analysis")}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    saFilter === "analysis"
                      ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-medium"
                      : "text-slate-500"
                  }`}
                >
                  Analysis 글만
                </button>
                <button
                  onClick={() => setSaFilter("all")}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    saFilter === "all"
                      ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-medium"
                      : "text-slate-500"
                  }`}
                >
                  어닝콜·발표 포함 전체
                </button>
              </div>
              <a
                href={saSymbolUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-medium hover:bg-amber-500/20"
              >
                SA 전체 보기 <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
              <button
                onClick={() => void refreshSaAnalysis()}
                disabled={loadingSa}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingSa ? "animate-spin" : ""}`}
                />
                {loadingSa ? "가져오는 중..." : "새로고침"}
              </button>
            </div>
          </div>

          {loadingSa && saArticles.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              {stock.ticker} Seeking Alpha 분석 글을 불러오는 중...
            </p>
          ) : (
            (() => {
              const analysisItems = saArticles.filter(
                (a) => a.kind === "analysis"
              );
              const buyCnt = analysisItems.filter(
                (a) => a.rating === "Strong Buy" || a.rating === "Buy"
              ).length;
              const holdCnt = analysisItems.filter(
                (a) => a.rating === "Hold"
              ).length;
              const sellCnt = analysisItems.filter(
                (a) => a.rating === "Sell" || a.rating === "Strong Sell"
              ).length;
              const visible =
                saFilter === "analysis" ? analysisItems : saArticles;
              if (visible.length === 0) {
                return (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    최근 등록된 Seeking Alpha 분석 글이 없습니다. 우측 상단 &quot;SA 전체 보기&quot;에서 직접 확인해 보세요.
                  </p>
                );
              }
              return (
                <div className="space-y-2">
                  {(buyCnt > 0 || holdCnt > 0 || sellCnt > 0) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] pb-1">
                      <span className="text-slate-500">최근 필자 투자의견 분포:</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium tabular-nums">
                        Buy {buyCnt}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium tabular-nums">
                        Hold {holdCnt}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 font-medium tabular-nums">
                        Sell {sellCnt}
                      </span>
                    </div>
                  )}
                  <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
                    {visible.map((art) => (
                      <a
                        key={art.id}
                        href={art.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start justify-between gap-3 py-3 hover:bg-slate-100/70 dark:hover:bg-slate-800/30 px-2 -mx-2 rounded-lg transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {art.kind === "analysis" && art.rating ? (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-tight ${saRatingBadgeClass(
                                  art.rating
                                )}`}
                              >
                                {art.rating}
                              </span>
                            ) : (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  art.kind === "analysis"
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                }`}
                              >
                                {art.kind === "analysis"
                                  ? "Analysis"
                                  : "Transcript"}
                              </span>
                            )}
                            <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                              {art.title}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                            <span>
                              필자:{" "}
                              <span className="text-slate-600 dark:text-slate-300">
                                {art.author}
                              </span>
                            </span>
                            {art.published_at && (
                              <span>
                                · {art.published_at.slice(0, 10)} (
                                {formatRelativeDate(art.published_at)})
                              </span>
                            )}
                            {art.comment_count != null && (
                              <span className="tabular-nums">
                                · 댓글 {art.comment_count}
                              </span>
                            )}
                          </div>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      </a>
                    ))}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* TAB: Valuation & DCF / Reverse DCF */}
      {tab === "valuation" && (
        <ValuationDcfTab
          ticker={stock.ticker}
          companyName={stock.name}
          fallbackPrice={m?.price}
        />
      )}

      {/* TAB: Peers / Comps & ProTips */}
      {tab === "peers" && <PeersCompareTab ticker={stock.ticker} />}

      {/* TAB 8: Full Reports & Substack */}
      {tab === "reports" && (
        <ReportsSubstackTab ticker={stock.ticker} companyName={stock.name} />
      )}

      {alertModalOpen && (
        <QuickAlertModal
          ticker={stock.ticker}
          companyName={stock.name}
          currentPrice={m?.price}
          onClose={() => setAlertModalOpen(false)}
        />
      )}
    </div>
  );
}
