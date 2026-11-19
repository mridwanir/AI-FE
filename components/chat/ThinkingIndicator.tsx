"use client";

import React from "react";

export interface ThinkingIndicatorProps {
  toolName?: string;
  statusSubtitle?: string;
  className?: string;
}

export type ToolExecutionSkeletonProps = ThinkingIndicatorProps;

export function getToolDisplayName(name?: string): string {
  switch (name) {
    case "get_executive_insight":
      return "Mengambil Capaian & Status Kepgub No. 373...";
    case "get_multi_horizon_forecast":
      return "Menghitung Proyeksi Multi-Horizon (T+1, W+1, M)...";
    case "get_seasonal_forecast":
      return "Menganalisis Dekomposisi Musiman 5 Tahun...";
    case "get_kinerja_growth":
      return "Mengevaluasi Pertumbuhan YoY KBM vs PKB...";
    case "get_spatial_ranking":
      return "Menghitung Peringkat Kompetitif & Klaster Samsat...";
    default:
      return "Memproses komputasi deterministik via Go MCP Server...";
  }
}

export const ThinkingIndicator: React.FC<ThinkingIndicatorProps> = ({
  toolName,
  statusSubtitle,
  className = "",
}) => {
  return (
    <div
      className={`my-2 flex items-center space-x-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200 ${className}`.trim()}
      role="status"
      aria-live="polite"
    >
      <div className="flex h-5 w-5 items-center justify-center flex-shrink-0">
        <svg
          className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v8H4z"
          />
        </svg>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold truncate text-blue-900 dark:text-blue-100">
          {getToolDisplayName(toolName)}
        </p>
        <p className="text-[11px] text-blue-700 dark:text-blue-300">
          {statusSubtitle || "Koneksi SSE Aktif: Menarik angka eksak deterministik bebas halusinasi."}
        </p>
      </div>
    </div>
  );
};

export const ToolExecutionSkeleton = ThinkingIndicator;
export default ThinkingIndicator;
