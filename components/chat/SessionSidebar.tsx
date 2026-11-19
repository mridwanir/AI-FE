"use client";

import React, { useState } from "react";
import {
  MessageSquare,
  Plus,
  Trash2,
  X,
  Search,
  Clock,
  ChevronRight,
  ShieldCheck,
  PanelLeftClose,
} from "lucide-react";
import type { ChatSession } from "@/lib/types/chat";

export interface SessionSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (session: ChatSession) => void;
  onNewSession: () => void;
  onDeleteSession: (sessionId: string, e: React.MouseEvent) => void;
  isLoadingSessions?: boolean;
}

export const SessionSidebar: React.FC<SessionSidebarProps> = ({
  isOpen,
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  isLoadingSessions = false,
}) => {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredSessions = sessions.filter((s) => {
    if (!searchQuery.trim()) return true;
    return (s.title || "").toLowerCase().includes(searchQuery.toLowerCase());
  });

  const formatDate = (isoString?: string) => {
    if (!isoString) return "";
    try {
      const date = new Date(isoString);
      if (isNaN(date.getTime())) return "";
      return date.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/40 backdrop-blur-xs md:hidden transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Panel */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col w-72 sm:w-80 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-xl md:shadow-none transition-transform duration-250 ease-in-out ${
          isOpen ? "translate-x-0" : "-translate-x-full md:-translate-x-full md:hidden"
        }`}
      >
        {/* Sidebar Header */}
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Riwayat Sesi
              </h2>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                {sessions.length} sesi tersimpan
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Tutup Navigasi Sesi"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Action Button: Sesi Baru */}
        <div className="p-3">
          <button
            type="button"
            onClick={onNewSession}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-semibold shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-500/50"
          >
            <Plus className="w-4 h-4" />
            <span>Mulai Sesi Baru</span>
          </button>
        </div>

        {/* Search Bar */}
        {sessions.length > 3 && (
          <div className="px-3 pb-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari sesi percakapan..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Sessions Scrollable List */}
        <div className="flex-1 overflow-y-auto px-2 py-1 space-y-1">
          {isLoadingSessions && sessions.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-slate-400">Memuat riwayat sesi...</p>
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="py-8 px-4 text-center space-y-2 text-slate-400 dark:text-slate-500">
              <Clock className="w-8 h-8 mx-auto stroke-1 opacity-50" />
              <p className="text-xs">
                {searchQuery
                  ? "Tidak ada sesi yang cocok dengan kata kunci pencarian."
                  : "Belum ada riwayat sesi. Klik 'Mulai Sesi Baru' untuk mengawali konsultasi."}
              </p>
            </div>
          ) : (
            filteredSessions.map((session) => {
              const isActive = session.id === activeSessionId;
              return (
                <div
                  key={session.id}
                  onClick={() => onSelectSession(session)}
                  className={`group relative flex items-start justify-between gap-2 p-2.5 rounded-xl cursor-pointer transition-all border ${
                    isActive
                      ? "bg-blue-50/90 dark:bg-blue-950/50 border-blue-300 dark:border-blue-700 shadow-2xs"
                      : "bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800/60 border-transparent hover:border-slate-200 dark:hover:border-slate-800"
                  }`}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      onSelectSession(session);
                    }
                  }}
                >
                  <div className="flex-1 min-w-0 pr-1">
                    <p
                      className={`text-xs font-medium truncate ${
                        isActive
                          ? "text-blue-900 dark:text-blue-200 font-semibold"
                          : "text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400"
                      }`}
                    >
                      {session.title || "Sesi Analisis Samsat"}
                    </p>
                    <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                      <span>{formatDate(session.updated_at || session.created_at)}</span>
                      {session.message_count !== undefined && session.message_count > 0 && (
                        <>
                          <span>•</span>
                          <span>{session.message_count} pesan</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Actions: Delete Session */}
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={(e) => onDeleteSession(session.id, e)}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/50 text-slate-400 hover:text-red-600 transition-opacity focus:opacity-100"
                      title="Hapus sesi ini"
                      aria-label="Hapus sesi"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    {isActive && (
                      <ChevronRight className="w-3.5 h-3.5 text-blue-500 flex-shrink-0 ml-1" />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="truncate">Sistem Sesi Aktif</span>
          </div>
          <span className="font-mono text-[10px]">Go REST 8082</span>
        </div>
      </aside>
    </>
  );
};

export default SessionSidebar;
