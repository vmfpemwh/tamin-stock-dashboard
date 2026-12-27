"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  FileUp,
  FolderOpen,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  SourceLinkItem,
  SourceLinksPayload,
  StockDocument,
} from "@/lib/types";

interface Props {
  ticker: string;
  initialDocuments: StockDocument[];
  initialSources: SourceLinksPayload | null;
}

type GroupKey = "ten_k" | "ten_q" | "eight_k" | "earnings_calls";

function formatBytes(bytes: number): string {
  if (!bytes) return "-";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function FilingsAndSourcesTab({
  ticker,
  initialDocuments,
  initialSources,
}: Props) {
  const [docs, setDocs] = useState<StockDocument[]>(initialDocuments);
  const [docType, setDocType] = useState<StockDocument["doc_type"]>("10-K");
  const [docPeriod, setDocPeriod] = useState("FY2025");
  const [docTitle, setDocTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const [docMsg, setDocMsg] = useState("");

  const [sources, setSources] = useState<SourceLinksPayload | null>(
    initialSources && initialSources.fetched_at ? initialSources : null
  );
  const [loadingSources, setLoadingSources] = useState(false);
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
  const [copiedMsg, setCopiedMsg] = useState("");
  const [bulkUrls, setBulkUrls] = useState("");
  const [addingBulk, setAddingBulk] = useState(false);

  async function fetchDocs() {
    const res = await fetch(`/api/stocks/${ticker}/documents`);
    if (res.ok) {
      const data = await res.json();
      setDocs(data.documents || []);
    }
  }

  async function fetchSources(refresh = false) {
    setLoadingSources(true);
    try {
      const res = await fetch(
        `/api/stocks/${ticker}/sources${refresh ? "?refresh=1" : ""}`
      );
      if (res.ok) {
        const data = await res.json();
        setSources(data.sources);
      }
    } finally {
      setLoadingSources(false);
    }
  }

  useEffect(() => {
    void fetchDocs();
    if (!initialSources || !initialSources.fetched_at) {
      void fetchSources(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setDocMsg("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("doc_type", docType);
      fd.append("period", docPeriod);
      fd.append("title", docTitle.trim() || file.name);
      const res = await fetch(`/api/stocks/${ticker}/documents`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setDocMsg(data.error || "업로드 실패");
      } else {
        setDocs((prev) => [data.document, ...prev]);
        setDocTitle("");
        setDocMsg(`"${file.name}" 업로드 완료`);
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleDeleteDoc(id: string) {
    const res = await fetch(`/api/stocks/${ticker}/documents?id=${id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setDocs((prev) => prev.filter((d) => d.id !== id));
    }
  }

  async function handleDeleteSourceLink(group: GroupKey, url: string) {
    // Optimistic remove
    if (sources) {
      setSources({
        ...sources,
        [group]: sources[group].filter((x) => x.url !== url),
      });
    }
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      next.delete(url);
      return next;
    });
    const res = await fetch(
      `/api/stocks/${ticker}/sources?group=${encodeURIComponent(
        group
      )}&url=${encodeURIComponent(url)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      const data = await res.json();
      if (data.sources) setSources(data.sources);
    }
  }

  function toggleUrl(url: string) {
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  }

  async function copyUrls(urls: string[], label: string) {
    if (urls.length === 0) return;
    await navigator.clipboard.writeText(urls.join("\n"));
    setCopiedMsg(`${label} (${urls.length}개 링크 복사됨)`);
    setTimeout(() => setCopiedMsg(""), 3000);
  }

  async function handleAddBulkCalls(e: React.FormEvent) {
    e.preventDefault();
    if (!bulkUrls.trim()) return;
    setAddingBulk(true);
    try {
      const res = await fetch(`/api/stocks/${ticker}/sources`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bulk_urls: bulkUrls }),
      });
      if (res.ok) {
        const data = await res.json();
        setSources(data.sources);
        setBulkUrls("");
        setCopiedMsg("어닝콜 링크를 저장했습니다.");
        setTimeout(() => setCopiedMsg(""), 2500);
      }
    } finally {
      setAddingBulk(false);
    }
  }

  const allSourceItems: SourceLinkItem[] = [
    ...(sources?.ten_k || []),
    ...(sources?.ten_q || []),
    ...(sources?.eight_k || []),
    ...(sources?.earnings_calls || []),
  ];

  const groups: Array<{
    key: GroupKey;
    title: string;
    subtitle: string;
    items: SourceLinkItem[];
  }> = [
    {
      key: "ten_k",
      title: "지난 5년 10-K (사업보고서)",
      subtitle: "SEC EDGAR 공식 원문",
      items: sources?.ten_k || [],
    },
    {
      key: "ten_q",
      title: "지난 3년 10-Q (분기보고서)",
      subtitle: "SEC EDGAR 공식 원문",
      items: sources?.ten_q || [],
    },
    {
      key: "eight_k",
      title: "지난 3년 8-K (실적 보도자료 · 주요 공시)",
      subtitle: "Item 2.02 실적발표 우선 표시",
      items: sources?.eight_k || [],
    },
    {
      key: "earnings_calls",
      title: "어닝콜 트랜스크립트 (roic.ai · 공개 링크)",
      subtitle: "공개 트랜스크립트 자동 수집 + roic.ai 분기별 링크 일괄 추가",
      items: sources?.earnings_calls || [],
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left 7 cols: NotebookLM Source Links Collection */}
      <div className="lg:col-span-7 rounded-xl border card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-emerald-500" />
              제미나이 노트북(NotebookLM)용 공시자료 소스 링크
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              필요 없는 링크는 휴지통으로 지우고, 원하는 링크만 복사해
              NotebookLM에 바로 붙여넣으세요.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void fetchSources(true)}
              disabled={loadingSources}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingSources ? "animate-spin" : ""}`}
              />
              링크 갱신
            </button>
            <button
              onClick={() =>
                void copyUrls(
                  selectedUrls.size > 0
                    ? Array.from(selectedUrls)
                    : allSourceItems.map((x) => x.url),
                  selectedUrls.size > 0 ? "선택 링크" : "전체 링크"
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              {selectedUrls.size > 0
                ? `선택 ${selectedUrls.size}개 복사`
                : "전체 링크 복사"}
            </button>
          </div>
        </div>

        {copiedMsg && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            {copiedMsg}
          </div>
        )}

        {loadingSources && !sources ? (
          <div className="py-10 text-center text-xs text-slate-500">
            SEC EDGAR에서 5년치 10-K, 3년치 10-Q·8-K와 어닝콜 링크를 수집 중...
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map((g) => (
              <div
                key={g.key}
                className="rounded-lg border subtle-surface p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                      {g.title}{" "}
                      <span className="text-slate-400 font-normal">
                        ({g.items.length})
                      </span>
                    </h4>
                    <p className="text-[10px] text-slate-500">{g.subtitle}</p>
                  </div>
                  {g.items.length > 0 && (
                    <button
                      onClick={() =>
                        void copyUrls(
                          g.items.map((x) => x.url),
                          g.title
                        )
                      }
                      className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      이 그룹 복사
                    </button>
                  )}
                </div>

                {g.items.length === 0 ? (
                  <p className="text-[11px] text-slate-400 py-1">
                    해당 기간 공시 링크 없음
                  </p>
                ) : (
                  <ul className="space-y-1 max-h-52 overflow-y-auto pr-1">
                    {g.items.map((item) => (
                      <li
                        key={item.url}
                        className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded hover:bg-slate-200/50 dark:hover:bg-slate-800/50"
                      >
                        <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={selectedUrls.has(item.url)}
                            onChange={() => toggleUrl(item.url)}
                            className="rounded border-slate-400 accent-emerald-500"
                          />
                          <span className="truncate text-slate-800 dark:text-slate-200">
                            {item.label}
                          </span>
                          {item.note && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 shrink-0">
                              {item.note}
                            </span>
                          )}
                        </label>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 text-slate-400 hover:text-emerald-500"
                            title="원문 열기"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              void handleDeleteSourceLink(g.key, item.url)
                            }
                            className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                            title="이 링크 삭제"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}

            {/* Bulk add roic.ai quarterly URLs */}
            <form
              onSubmit={handleAddBulkCalls}
              className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  roic.ai 분기별 어닝콜 링크 여러 줄 일괄 추가
                </span>
                <a
                  href={`https://roic.ai/quote/${ticker}/transcripts`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  roic.ai {ticker} 열기 <ArrowUpRight className="w-3 h-3" />
                </a>
              </div>
              <textarea
                value={bulkUrls}
                onChange={(e) => setBulkUrls(e.target.value)}
                rows={3}
                placeholder={`한 줄에 하나씩 붙여넣으세요:\nhttps://roic.ai/quote/${ticker}/transcripts/...`}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface p-2 text-xs text-slate-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={addingBulk}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 text-white text-xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingBulk ? "추가 중..." : "어닝콜 링크 저장"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Right 5 cols: Filing File Upload Archive */}
      <div className="lg:col-span-5 rounded-xl border card-surface p-5 space-y-4 h-fit">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <FolderOpen className="w-4 h-4 text-emerald-500" />
            공시자료 파일 보관함 (Supabase Storage)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            지난 몇 년간 10-K, 10-Q, 어닝콜 PDF·텍스트·발표자료를 종목별로
            보관합니다.
          </p>
        </div>

        <div className="rounded-lg border subtle-surface p-3.5 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                문서 분류
              </label>
              <select
                value={docType}
                onChange={(e) =>
                  setDocType(e.target.value as StockDocument["doc_type"])
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 card-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              >
                <option value="10-K">10-K 사업보고서</option>
                <option value="10-Q">10-Q 분기보고서</option>
                <option value="8-K">8-K 공시/실적</option>
                <option value="earnings_call">어닝콜 트랜스크립트</option>
                <option value="presentation">IR 발표자료</option>
                <option value="other">기타 리포트</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                기간 (연도/분기)
              </label>
              <input
                value={docPeriod}
                onChange={(e) => setDocPeriod(e.target.value)}
                placeholder="FY2025 / 2026 Q3"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 card-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              문서 제목 (비우면 파일명 사용)
            </label>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder={`예: ${ticker} FY2025 10-K`}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 card-surface px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <label className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500/60 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
            <FileUp className="w-4 h-4 text-emerald-500" />
            {uploading
              ? "업로드 중..."
              : "PDF / TXT / HTML / DOCX 파일 선택하여 업로드"}
            <input
              type="file"
              disabled={uploading}
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>

          {docMsg && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
              {docMsg}
            </p>
          )}
        </div>

        <div className="space-y-2">
          {docs.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              아직 업로드된 공시자료 파일이 없습니다.
            </p>
          ) : (
            docs.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 rounded-lg border subtle-surface p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      {d.doc_type}
                    </span>
                    {d.period && (
                      <span className="text-[10px] text-slate-500">
                        {d.period}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-medium text-slate-900 dark:text-white truncate mt-1">
                    {d.title}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {d.file_name} · {formatBytes(d.file_size)}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {d.download_url && (
                    <a
                      href={d.download_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title="파일 열기/다운로드"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    onClick={() => void handleDeleteDoc(d.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                    title="삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
