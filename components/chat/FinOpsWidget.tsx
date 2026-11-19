"use client";

import React from "react";
import { Coins } from "lucide-react";

export interface FinOpsWidgetProps {
  totalTokens: number;
  costIdr: number;
  model?: string;
  modelName?: string;
  costUsd?: number;
  promptTokens?: number;
  completionTokens?: number;
  compact?: boolean;
  className?: string;
}

export function formatFinOpsWidget(
  totalTokens: number,
  costIdr: number,
  model = "gpt-6-luna"
) {
  const safeTokens = Math.max(0, Number(totalTokens || 0));
  const safeCost = Math.max(0, Number(costIdr || 0));
  const formattedIdr = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(safeCost);

  return {
    totalTokens: safeTokens,
    costIdr: safeCost,
    formattedIdr,
    model,
    displayText: `${safeTokens.toLocaleString("id-ID")} tokens (~${formattedIdr})`,
  };
}

export const FinOpsWidget: React.FC<FinOpsWidgetProps> = ({
  totalTokens,
  costIdr,
  model,
  modelName,
  compact = false,
  className = "",
}) => {
  const resolvedModel = model || modelName || "gpt-6-luna";
  const { displayText, formattedIdr } = formatFinOpsWidget(
    totalTokens,
    costIdr,
    resolvedModel
  );

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 ${className}`.trim()}
        title={`${totalTokens.toLocaleString("id-ID")} tokens consumed (${resolvedModel})`}
      >
        <Coins className="w-3 h-3 opacity-80" />
        <span>{formattedIdr}</span>
      </span>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80 shadow-sm ${className}`.trim()}
      title={`Model: ${resolvedModel} | Total Tokens: ${totalTokens.toLocaleString("id-ID")}`}
    >
      <Coins className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
      <span>{displayText}</span>
    </div>
  );
};

export default FinOpsWidget;
