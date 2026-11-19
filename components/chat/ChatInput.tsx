"use client";

import React, { useState, useRef, useEffect } from "react";
import { Send, Square } from "lucide-react";

export interface ChatInputProps {
  onSendMessage?: (query: string) => void;
  onSubmit?: (query?: string) => void;
  onStopGeneration?: () => void;
  onStop?: () => void;
  isGenerating?: boolean;
  isLoading?: boolean;
  disabled?: boolean;
  placeholder?: string;
  value?: string;
  onChange?: (val: string) => void;
  className?: string;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  onSendMessage,
  onSubmit,
  onStopGeneration,
  onStop,
  isGenerating = false,
  isLoading = false,
  disabled = false,
  placeholder = "Tanyakan perihal capaian PKB, proyeksi T+1, ranking Samsat...",
  value: controlledValue,
  onChange: controlledOnChange,
  className = "",
}) => {
  const [internalValue, setInternalValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isControlled = controlledValue !== undefined;
  const currentValue = isControlled ? controlledValue : internalValue;
  const isBusy = isGenerating || isLoading;

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (isControlled) {
      controlledOnChange?.(e.target.value);
    } else {
      setInternalValue(e.target.value);
    }
  };

  const handleSend = () => {
    const trimmed = currentValue.trim();
    if (!trimmed || isBusy || disabled) return;

    if (onSendMessage) {
      onSendMessage(trimmed);
    } else if (onSubmit) {
      onSubmit(trimmed);
    }

    if (isControlled) {
      controlledOnChange?.("");
    } else {
      setInternalValue("");
    }

    // Reset textarea height
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleStop = () => {
    if (onStopGeneration) {
      onStopGeneration();
    } else if (onStop) {
      onStop();
    }
  };

  // Auto-resize textarea height as user types
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(
        textareaRef.current.scrollHeight,
        160
      )}px`;
    }
  }, [currentValue]);

  return (
    <div
      className={`relative flex items-end gap-2 p-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl shadow-sm focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-blue-500 transition-all ${className}`.trim()}
    >
      <textarea
        ref={textareaRef}
        rows={1}
        value={currentValue}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        disabled={disabled || isBusy}
        placeholder={placeholder}
        className="w-full resize-none max-h-40 py-1.5 px-3 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed leading-relaxed"
        aria-label="Input pesan chat"
      />

      <div className="flex-shrink-0 flex items-center mb-0.5">
        {isBusy ? (
          <button
            type="button"
            onClick={handleStop}
            className="p-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-red-500/50"
            title="Hentikan pembuatan respon"
            aria-label="Hentikan pembuatan respon"
          >
            <Square className="w-4 h-4 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSend}
            disabled={!currentValue.trim() || disabled}
            className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 text-white disabled:text-slate-400 dark:disabled:text-slate-600 shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-500/50 disabled:cursor-not-allowed"
            title="Kirim pesan (Enter)"
            aria-label="Kirim pesan"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export default ChatInput;
