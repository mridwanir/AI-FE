"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  Activity,
  Plus,
  Sparkles,
  TrendingUp,
  BarChart3,
  MapPin,
  Calendar,
  AlertTriangle,
  X,
  PanelLeft,
  Loader2,
} from "lucide-react";
import {
  BalonChat,
  ThinkingIndicator,
  DataSourceBadge,
  FinOpsWidget,
  ChatInput,
  SessionSidebar,
  SAMSAT_SUGGESTED_TOPICS,
} from "@/components/chat";
import { USD_TO_IDR_RATE } from "@/lib/config/pricing";
import { chatApiService } from "@/lib/services/chatApiService";
import { streamChatCompletions } from "@/lib/services/chatStreamService";
import type { ChatApiResponse, ChatSession, ChatModelTier } from "@/lib/types/chat";

interface UIMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  toolName?: string;
  dataSourceTier?: "LIVE_CENTRAL" | "SNAPSHOT" | string;
  waktuUpdate?: string;
  tokens?: number;
  costIdr?: number;
  formattedCostIdr?: string;
  finopsCostFormatted?: string;
}

const CAPABILITY_CARDS = [
  {
    icon: Activity,
    title: "Pacing & Capaian Kepgub 373",
    description: "Evaluasi target vs realisasi harian PKB Jawa Barat secara real-time.",
    prompt: "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?",
    color: "blue",
  },
  {
    icon: TrendingUp,
    title: "Proyeksi Kas T+1 Multi-Horizon",
    description: "Proyeksi kas harian, mingguan, dan bulanan deterministik bebas halusinasi.",
    prompt: "Berapa proyeksi penerimaan kas PKB T+1 esok hari?",
    color: "emerald",
  },
  {
    icon: Calendar,
    title: "Dekomposisi Musiman 5 Tahun",
    description: "Analisis tren musiman, anomali cuti bersama, dan kurva penerimaan.",
    prompt: "Lakukan analisis dekomposisi musiman PKB 5 tahun terakhir",
    color: "purple",
  },
  {
    icon: BarChart3,
    title: "Pertumbuhan YoY KBM vs PKB",
    description: "Evaluasi elastisitas pertumbuhan unit kendaraan terhadap penerimaan pajak.",
    prompt: "Mengevaluasi Pertumbuhan YoY KBM vs PKB periode bulanan",
    color: "amber",
  },
  {
    icon: MapPin,
    title: "Ranking Klaster Samsat",
    description: "Komparasi kinerja kompetitif antar UPTD Samsat se-Jawa Barat (Klaster K1).",
    prompt: "Cek ranking dan anomali Samsat Kota Depok",
    color: "rose",
  },
];

const DEFAULT_USER_ID = "pimpinan-bapenda";

export default function HomePage() {
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [isLoadingSessions, setIsLoadingSessions] = useState<boolean>(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [activeTool, setActiveTool] = useState<string | undefined>(undefined);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [finopsTotals, setFinopsTotals] = useState({
    totalTokens: 0,
    costIdr: 0,
  });
  const [modelTier, setModelTier] = useState<ChatModelTier>("fast");

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load list of chat sessions from Go Backend REST API / Local Storage fallback
  const loadSessions = useCallback(async () => {
    setIsLoadingSessions(true);
    try {
      const list = await chatApiService.getSessions(DEFAULT_USER_ID);
      setSessions(list);
    } catch (err) {
      console.warn("Gagal memuat riwayat sesi:", err);
    } finally {
      setIsLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  // Auto-scroll to bottom of conversation
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isGenerating, isLoadingHistory]);

  // Switch active session and retrieve past messages
  const handleSelectSession = async (session: ChatSession) => {
    if (session.id === sessionId && messages.length > 0) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    setIsGenerating(false);
    setErrorBanner(null);
    setSessionId(session.id);
    setIsLoadingHistory(true);

    try {
      const historyList = await chatApiService.getMessages(session.id);
      const mapped: UIMessage[] = historyList.map((m) => {
        const dateObj = m.created_at ? new Date(m.created_at) : new Date();
        const timeStr = !isNaN(dateObj.getTime())
          ? dateObj.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
          : "";

        const costInIdr = m.estimated_cost_usd
          ? Math.round(m.estimated_cost_usd * USD_TO_IDR_RATE)
          : undefined;

        return {
          id: m.id,
          role: m.role as any,
          content: m.content,
          timestamp: timeStr,
          toolName: m.tool_name,
          tokens: m.total_tokens,
          costIdr: costInIdr,
          formattedCostIdr: costInIdr ? `Rp ${costInIdr.toLocaleString("id-ID")}` : undefined,
          finopsCostFormatted: costInIdr ? `Rp ${costInIdr.toLocaleString("id-ID")}` : undefined,
        };
      });

      setMessages(mapped);

      // Restore FinOps cumulative totals for this session
      setFinopsTotals({
        totalTokens: session.total_tokens || 0,
        costIdr: Math.round((session.estimated_cost_usd || 0) * USD_TO_IDR_RATE),
      });
    } catch (err: any) {
      console.error("Gagal memuat pesan sesi:", err);
      setErrorBanner("Gagal memuat riwayat percakapan sesi ini.");
    } finally {
      setIsLoadingHistory(false);
    }
  };

  // Delete a specific session
  const handleDeleteSession = async (sessId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await chatApiService.deleteSession(sessId);
      setSessions((prev) => prev.filter((s) => s.id !== sessId));
      if (sessionId === sessId) {
        handleNewSession();
      }
    } catch (err) {
      console.error("Gagal menghapus sesi:", err);
    }
  };

  // Start a fresh, unpersisted new session without losing old sessions
  const handleNewSession = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setSessionId(null);
    setMessages([]);
    setErrorBanner(null);
    setIsGenerating(false);
    setActiveTool(undefined);
    setFinopsTotals({ totalTokens: 0, costIdr: 0 });
    // Refresh session catalog to ensure message counts and timestamps stay in sync
    loadSessions();
  };

  const handleSendMessage = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed || isGenerating) return;

    setErrorBanner(null);
    const now = new Date();
    const timeStr = now.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });

    const userMessage: UIMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
      timestamp: timeStr,
    };

    const assistantMsgId = `asst-${Date.now()}`;
    const initialAssistantMessage: UIMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      timestamp: timeStr,
      dataSourceTier: "LIVE_CENTRAL",
      waktuUpdate: timeStr,
    };

    const updatedMessages = [...messages, userMessage];
    setMessages([...updatedMessages, initialAssistantMessage]);
    setIsGenerating(true);
    setActiveTool(undefined);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      const historyPayload = updatedMessages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

      let accumulatedContent = "";
      let executedToolName: string | undefined = undefined;

      await streamChatCompletions({
        sessionId: sessionId || undefined,
        query: trimmed,
        tier: modelTier,
        history: historyPayload,
        signal: abortController.signal,
        onToolStart: (event) => {
          executedToolName = event.tool;
          setActiveTool(event.tool);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, toolName: event.tool } : m
            )
          );
        },
        onDelta: (chunk) => {
          accumulatedContent += chunk;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: accumulatedContent } : m
            )
          );
        },
        onDone: (doneData) => {
          const isNewSessionCreated = !sessionId && Boolean(doneData.session_id);
          if (doneData.session_id && doneData.session_id !== sessionId) {
            setSessionId(doneData.session_id);
          }

          const primaryTool = doneData.tool_calls?.[0]?.name || executedToolName;
          const toolResult = doneData.tool_calls?.[0]?.result as any;
          const tier = toolResult?.data_source_tier || "LIVE_CENTRAL";
          const waktuUpdate = toolResult?.waktu_penarikan || timeStr;

          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: accumulatedContent || m.content,
                    toolName: primaryTool,
                    dataSourceTier: tier,
                    waktuUpdate,
                    tokens: doneData.total_tokens,
                    costIdr: doneData.cost_idr,
                    formattedCostIdr: doneData.formatted_idr,
                    finopsCostFormatted: doneData.formatted_idr,
                  }
                : m
            )
          );

          if (doneData.total_tokens || doneData.cost_idr) {
            setFinopsTotals((prev) => ({
              totalTokens: prev.totalTokens + (doneData.total_tokens || 0),
              costIdr: prev.costIdr + (doneData.cost_idr || 0),
            }));
          }

          if (isNewSessionCreated) {
            loadSessions();
          }
        },
        onError: (err) => {
          throw err;
        },
      });
    } catch (err: any) {
      if (err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: m.content
                    ? `${m.content}\n\n*(Analisis dihentikan oleh pimpinan)*`
                    : "*(Analisis dihentikan oleh pimpinan)*",
                }
              : m
          )
        );
      } else {
        console.error("Kesalahan komunikasi AI Gateway /api/chat:", err);
        setErrorBanner(
          err.message ||
            "Gagal menghubungi Backend Go BE STRONG. Silakan periksa koneksi lokal (port 8082) atau coba kembali."
        );
        // Remove empty placeholder message if no chunks were received
        setMessages((prev) =>
          prev.filter((m) => m.id !== assistantMsgId || m.content.length > 0)
        );
      }
    } finally {
      setIsGenerating(false);
      setActiveTool(undefined);
      abortControllerRef.current = null;
    }
  };

  const handleStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans">
      {/* Session Navigation Sidebar (Preserves Past Chats) */}
      <SessionSidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        sessions={sessions}
        activeSessionId={sessionId}
        onSelectSession={handleSelectSession}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        isLoadingSessions={isLoadingSessions}
      />

      {/* Main Copilot Chat Workspace */}
      <main className="flex flex-col flex-1 h-screen overflow-hidden min-w-0">
        {/* Executive Header */}
        <header className="flex-shrink-0 z-20 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3 sm:px-6 py-2.5 sm:py-3 shadow-xs">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
            {/* Left: Sidebar Toggle & Brand Identity */}
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsSidebarOpen((prev) => !prev)}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors focus:outline-none"
                title={isSidebarOpen ? "Sembunyikan panel riwayat sesi" : "Tampilkan riwayat sesi percakapan"}
                aria-label="Toggle Panel Sesi"
              >
                <PanelLeft className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </button>

              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 flex-shrink-0">
                <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                    BE STRONG Copilot
                  </h1>
                  <DataSourceBadge tier="LIVE_CENTRAL" />
                </div>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                  Sistem Pendukung Keputusan Eksekutif — Bapenda Jawa Barat
                </p>
              </div>
            </div>

            {/* Right: Controls & FinOps Ledger */}
            <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0">
              {/* FinOps Cumulative Stats */}
              <div className="hidden md:flex items-center gap-2 border-r border-slate-200 dark:border-slate-800 pr-3">
                <div className="text-right">
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-semibold">
                    Kurs Acuan
                  </span>
                  <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    Rp {USD_TO_IDR_RATE.toLocaleString("id-ID")}/$
                  </span>
                </div>
                <FinOpsWidget
                  totalTokens={finopsTotals.totalTokens}
                  costIdr={finopsTotals.costIdr}
                />
              </div>

              {/* AI Gateway Model Tier Selector */}
              <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 text-xs">
                <button
                  type="button"
                  onClick={() => setModelTier("fast")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                    modelTier === "fast"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                  title="Tier Fast: Komputasi kilat deterministik & hemat token"
                >
                  ⚡ Fast
                </button>
                <button
                  type="button"
                  onClick={() => setModelTier("deep")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                    modelTier === "deep"
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                  title="Tier Deep: Analisis komprehensif mendalam multi-horizon"
                >
                  🔬 Deep
                </button>
              </div>

              {/* Sesi Baru Header Button */}
              <button
                type="button"
                onClick={handleNewSession}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                title="Mulai percakapan baru (sesi lama tetap tersimpan di riwayat)"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sesi Baru</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Conversation Container */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6">
          <div className="max-w-4xl mx-auto space-y-4 min-h-full flex flex-col justify-between">
            {/* Loading Indicator for Switching Sessions */}
            {isLoadingHistory ? (
              <div className="my-auto py-16 text-center space-y-3">
                <Loader2 className="w-7 h-7 text-blue-600 dark:text-blue-400 animate-spin mx-auto" />
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Memuat riwayat sesi percakapan...
                </p>
              </div>
            ) : messages.length === 0 ? (
              /* Welcome Screen if Empty */
              <div className="my-auto py-6 sm:py-8 space-y-6 sm:space-y-8 animate-fadeIn">
                {/* Hero Banner */}
                <div className="text-center max-w-2xl mx-auto space-y-3">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Kecerdasan Buatan Deterministik Bebas Halusinasi</span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                    Dashboard Copilot Eksekutif PKB
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Konsultasikan evaluasi pencapaian target Kepgub No. 373, proyeksi penerimaan kas deterministik T+1, dekomposisi tren musiman, hingga pemeringkatan klaster UPTD Samsat se-Jawa Barat.
                  </p>
                </div>

                {/* 5 Analytical Capability Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {CAPABILITY_CARDS.map((card, idx) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSendMessage(card.prompt)}
                        className="text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-600 hover:shadow-md transition-all group focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                      >
                        <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                          <Icon className="w-4 h-4" />
                        </div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white mb-1 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                          {card.title}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {card.description}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Suggested Topic Chips */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-2">
                    Pertanyaan Populer Pimpinan:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {SAMSAT_SUGGESTED_TOPICS.map((topic, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSendMessage(topic)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors shadow-2xs"
                      >
                        💡 {topic}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* Dialogue Thread */
              <div className="space-y-4 pb-2">
                {messages.map((msg, idx) => {
                  const isLast = idx === messages.length - 1;
                  const isCurrentlyStreaming = isGenerating && isLast && msg.role === "assistant";
                  return (
                    <BalonChat
                      key={msg.id}
                      id={msg.id}
                      role={msg.role}
                      content={msg.content}
                      timestamp={msg.timestamp}
                      toolName={msg.toolName}
                      dataSourceTier={msg.dataSourceTier}
                      waktuUpdate={msg.waktuUpdate}
                      tokens={msg.tokens}
                      costIdr={msg.costIdr}
                      formattedCostIdr={msg.formattedCostIdr}
                      finopsCostFormatted={msg.finopsCostFormatted}
                      onSuggestTopic={handleSendMessage}
                      isStreaming={isCurrentlyStreaming}
                    />
                  );
                })}

                {/* In-Flight Thinking Skeleton: only rendered as fallback if no assistant bubble is mounted */}
                {isGenerating && messages[messages.length - 1]?.role !== "assistant" && (
                  <ThinkingIndicator
                    toolName={activeTool}
                    statusSubtitle="Koneksi SSE Aktif: Menarik angka eksak deterministik bebas halusinasi."
                  />
                )}

                {/* Error Banner Notification */}
                {errorBanner && (
                  <div
                    className="my-3 flex items-start justify-between gap-3 p-3.5 rounded-xl border border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200 text-xs shadow-sm"
                    role="alert"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">Terjadi Gangguan Komunikasi</p>
                        <p className="mt-0.5 text-red-700 dark:text-red-300">{errorBanner}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setErrorBanner(null)}
                      className="p-1 hover:bg-red-100 dark:hover:bg-red-900 rounded text-red-600 dark:text-red-300"
                      title="Tutup pesan error"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        {/* Fixed / Sticky Input Bar */}
        <footer className="flex-shrink-0 z-20 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-3 sm:p-4">
          <div className="max-w-4xl mx-auto space-y-2">
            <ChatInput
              onSendMessage={handleSendMessage}
              onStopGeneration={handleStopGeneration}
              isGenerating={isGenerating}
              disabled={false}
              placeholder="Tanyakan analisis PKB (e.g., 'Bagaimana evaluasi pacing PKB Jawa Barat hari ini?')..."
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
              <span>
                Mandat Resmi Bapenda Jabar • BE STRONG Model v1.0
              </span>
              <span className="font-mono hidden sm:inline">
                Go Backend :8082 • Deterministic MCP Tooling
              </span>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
