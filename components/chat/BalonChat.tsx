"use client";

import React, { useState } from "react";
import { Copy, Check } from "lucide-react";
import { DataSourceBadge } from "./DataSourceBadge";
import { DomainRefusalCard } from "./DomainRefusalCard";
import { FinOpsWidget } from "./FinOpsWidget";
import { MarkdownContent } from "./MarkdownContent";
import { evaluateDataSourceBadge, type DataSourceBadgeState } from "./DataSourceBadge";
import type { ChatMessage, ChatRole } from "@/lib/types/chat";
import { calculateFinOpsCost } from "@/lib/config/pricing";

export interface BalonChatProps {
  id?: string;
  role: "user" | "assistant" | "system" | "tool" | ChatRole;
  content: string;
  timestamp?: string;
  modelName?: string;
  toolName?: string;
  dataSourceTier?: "LIVE_CENTRAL" | "SNAPSHOT" | string;
  badge?: "LIVE_CENTRAL" | "SNAPSHOT" | string;
  waktuUpdate?: string;
  tokens?: number;
  costIdr?: number;
  formattedCostIdr?: string;
  finopsCostFormatted?: string;
  onSuggestTopic?: (topic: string) => void;
  className?: string;
}

export interface BalonChatView {
  id: string;
  role: ChatRole;
  content: string;
  isAssistant: boolean;
  formattedTime: string;
  badge?: DataSourceBadgeState;
  finopsCostFormatted?: string;
}

export function formatBalonChat(props: BalonChatProps): {
  containerClass: string;
  bubbleClass: string;
  isUser: boolean;
  content: string;
} {
  const isUser = props.role === "user";
  return {
    containerClass: isUser ? "flex justify-end my-2" : "flex justify-start my-2",
    bubbleClass: isUser
      ? "bg-blue-600 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[80%]"
      : "bg-slate-100 text-slate-900 border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-2.5 max-w-[80%]",
    isUser,
    content: props.content,
  };
}

export function formatBalonChatView(
  message: ChatMessage,
  tier?: string
): BalonChatView {
  const isAssistant = message.role === "assistant";
  let finopsCostFormatted: string | undefined;

  if (isAssistant && (message.prompt_tokens || message.completion_tokens)) {
    const calc = calculateFinOpsCost(
      Math.max(0, Number(message.prompt_tokens || 0)),
      Math.max(0, Number(message.completion_tokens || 0)),
      message.model_name || "gpt-6-luna"
    );
    finopsCostFormatted = calc.formattedIdr;
  }

  const dateObj = message.created_at ? new Date(message.created_at) : new Date();
  const formattedTime = !isNaN(dateObj.getTime())
    ? dateObj.toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return {
    id: message.id,
    role: message.role,
    content: message.content,
    isAssistant,
    formattedTime,
    badge: tier ? evaluateDataSourceBadge(tier) : undefined,
    finopsCostFormatted,
  };
}

export const BalonChat: React.FC<BalonChatProps> = (props) => {
  const {
    role,
    content,
    timestamp,
    dataSourceTier,
    badge,
    waktuUpdate,
    tokens,
    costIdr,
    formattedCostIdr,
    finopsCostFormatted,
    onSuggestTopic,
    className = "",
  } = props;

  const [copied, setCopied] = useState(false);

  const { containerClass, bubbleClass, isUser } = formatBalonChat(props);
  const activeTier = dataSourceTier || badge;
  const isAssistant = role === "assistant";

  // Check if assistant response contains refusal indicator
  const isDomainRefusal =
    isAssistant &&
    (content.toLowerCase().includes("batasan domain mandat kedinasan") ||
      content.toLowerCase().includes("marwah kedinasan") ||
      content.toLowerCase().includes("bukan merupakan ranah"));

  const handleCopy = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(content);
      } else if (typeof document !== "undefined") {
        const textArea = document.createElement("textarea");
        textArea.value = content;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.warn("Gagal menyalin teks ke clipboard:", err);
    }
  };

  if (role === "system") {
    return (
      <div className={`flex justify-center my-3 ${className}`.trim()}>
        <div className="bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs px-3 py-1.5 rounded-full font-mono max-w-[85%] text-center">
          {content}
        </div>
      </div>
    );
  }

  return (
    <div className={`${containerClass} ${className}`.trim()}>
      <div className={`${bubbleClass} shadow-sm group relative flex flex-col gap-1.5`}>
        {/* Assistant Header: Data source badge & action buttons */}
        {isAssistant && (
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-1.5 mb-0.5 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              {activeTier && (
                <DataSourceBadge tier={activeTier} waktuUpdate={waktuUpdate} />
              )}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 p-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors focus:outline-none"
              title="Salin jawaban"
              aria-label="Salin pesan ke clipboard"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium text-[10px]">
                    Tersalin
                  </span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline text-[10px]">Salin</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Message Content with Markdown & Table Rendering */}
        <MarkdownContent content={content} isUser={isUser} />

        {/* Optional Domain Refusal Card embed for out-of-scope assistant responses */}
        {isDomainRefusal && onSuggestTopic && (
          <DomainRefusalCard onSuggestTopic={onSuggestTopic} />
        )}

        {/* Metadata Footer: Timestamp & FinOps cost */}
        <div
          className={`flex items-center gap-2 mt-0.5 text-[10px] ${
            isUser ? "text-blue-100 justify-end" : "text-slate-500 dark:text-slate-400 justify-between"
          }`}
        >
          {isAssistant && (
            <div className="flex items-center gap-2">
              {(finopsCostFormatted || formattedCostIdr) && (
                <span className="font-mono opacity-80" title="Biaya inferensi query">
                  ~{finopsCostFormatted || formattedCostIdr}
                </span>
              )}
              {tokens !== undefined && costIdr !== undefined && !finopsCostFormatted && (
                <FinOpsWidget
                  totalTokens={tokens}
                  costIdr={costIdr}
                  model={props.modelName}
                  compact
                />
              )}
            </div>
          )}

          {timestamp && (
            <span className="opacity-75 font-mono">{timestamp}</span>
          )}
        </div>
      </div>
    </div>
  );
};

export default BalonChat;
