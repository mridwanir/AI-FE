"use client";

import React, { useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export interface MarkdownContentProps {
  content: string;
  isUser?: boolean;
  className?: string;
}

/**
 * Pre-processes raw LLM text to ensure standard CommonMark and GFM parsing:
 * 1. Inserts required empty lines before and after tables (| ... |).
 * 2. Inserts required empty lines before markdown headings (### ...).
 * 3. Inserts required empty lines before list blocks (- ... or 1. ...).
 * 4. Normalizes multiple empty lines.
 */
export function cleanMarkdown(content: string): string {
  if (!content) return "";

  const lines = content.split("\n");
  const processed: string[] = [];
  let inTable = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const isTableLine = trimmed.startsWith("|") && trimmed.endsWith("|");
    const isHeading = /^#{1,6}\s/.test(trimmed);
    const isListItem = /^[-*]\s/.test(trimmed) || /^\d+\.\s/.test(trimmed);

    // If starting a table and previous line is not empty, insert empty line
    if (isTableLine && !inTable) {
      if (processed.length > 0 && processed[processed.length - 1].trim() !== "") {
        processed.push("");
      }
      inTable = true;
    } else if (!isTableLine && inTable) {
      // Ending a table
      if (trimmed !== "") {
        processed.push("");
      }
      inTable = false;
    }

    // If starting a heading and previous line is not empty, insert empty line
    if (isHeading && processed.length > 0 && processed[processed.length - 1].trim() !== "") {
      processed.push("");
    }

    // If starting a list item after normal text, insert empty line
    if (isListItem && processed.length > 0 && processed[processed.length - 1].trim() !== "") {
      const prev = processed[processed.length - 1].trim();
      const prevIsList = /^[-*]\s/.test(prev) || /^\d+\.\s/.test(prev);
      if (!prevIsList) {
        processed.push("");
      }
    }

    processed.push(line);
  }

  return processed.join("\n");
}

export const MarkdownContent: React.FC<MarkdownContentProps> = ({
  content,
  isUser = false,
  className = "",
}) => {
  const cleaned = useMemo(() => cleanMarkdown(content), [content]);

  if (isUser) {
    // For user messages, simple clean text display is best
    return (
      <div className={`text-sm leading-relaxed whitespace-pre-wrap break-words text-white ${className}`.trim()}>
        {content}
      </div>
    );
  }

  return (
    <div className={`text-sm leading-relaxed space-y-2 text-slate-800 dark:text-slate-200 break-words ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Executive GFM Table
          table: ({ node, ...props }) => (
            <div className="overflow-x-auto my-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
              <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs text-left" {...props} />
            </div>
          ),
          thead: ({ node, ...props }) => (
            <thead className="bg-slate-100/90 dark:bg-slate-800/90 font-bold text-slate-800 dark:text-slate-200 tracking-wider uppercase text-[11px]" {...props} />
          ),
          tbody: ({ node, ...props }) => (
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 bg-white dark:bg-slate-900" {...props} />
          ),
          tr: ({ node, ...props }) => (
            <tr className="hover:bg-blue-50/50 dark:hover:bg-slate-800/50 transition-colors" {...props} />
          ),
          th: ({ node, ...props }) => (
            <th className="px-3.5 py-2.5 font-bold whitespace-nowrap" {...props} />
          ),
          td: ({ node, ...props }) => (
            <td className="px-3.5 py-2 whitespace-nowrap text-slate-700 dark:text-slate-300 font-normal" {...props} />
          ),

          // Headings
          h1: ({ node, ...props }) => (
            <h1 className="text-base font-bold text-slate-900 dark:text-white mt-4 mb-2 pb-1 border-b border-slate-200 dark:border-slate-800" {...props} />
          ),
          h2: ({ node, ...props }) => (
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mt-3.5 mb-1.5" {...props} />
          ),
          h3: ({ node, ...props }) => (
            <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 mt-3 mb-1" {...props} />
          ),
          h4: ({ node, ...props }) => (
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-2 mb-0.5" {...props} />
          ),

          // Paragraphs & Emphasis
          p: ({ node, ...props }) => (
            <p className="my-1.5 leading-relaxed" {...props} />
          ),
          strong: ({ node, ...props }) => (
            <strong className="font-bold text-slate-950 dark:text-white" {...props} />
          ),
          em: ({ node, ...props }) => (
            <em className="italic text-slate-700 dark:text-slate-300" {...props} />
          ),

          // Lists
          ul: ({ node, ...props }) => (
            <ul className="list-disc list-outside pl-5 space-y-1 my-2 text-slate-700 dark:text-slate-300" {...props} />
          ),
          ol: ({ node, ...props }) => (
            <ol className="list-decimal list-outside pl-5 space-y-1 my-2 text-slate-700 dark:text-slate-300" {...props} />
          ),
          li: ({ node, ...props }) => (
            <li className="leading-relaxed pl-0.5" {...props} />
          ),

          // Blockquotes
          blockquote: ({ node, ...props }) => (
            <blockquote className="border-l-4 border-blue-500 bg-blue-50/50 dark:bg-blue-950/30 dark:border-blue-400 pl-3.5 py-1.5 my-2.5 rounded-r text-xs text-slate-700 dark:text-slate-300 italic" {...props} />
          ),

          // Code blocks & Inline Code
          code: ({ node, inline, ...props }: any) => {
            if (inline) {
              return (
                <code
                  className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-blue-700 dark:text-blue-300 font-mono text-xs font-medium"
                  {...props}
                />
              );
            }
            return (
              <pre className="p-3 my-2 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto border border-slate-800">
                <code {...props} />
              </pre>
            );
          },

          // Horizontal rule
          hr: ({ node, ...props }) => (
            <hr className="my-4 border-slate-200 dark:border-slate-800" {...props} />
          ),
        }}
      >
        {cleaned}
      </ReactMarkdown>
    </div>
  );
};

export default MarkdownContent;
