/**
 * lib/services/chatStreamService.ts
 * Real-time SSE Chat Stream Service for BE STRONG Copilot (AI-FE).
 * Consumes the Go Backend Server-Side AI Gateway (POST /api/v1/chat/completions)
 * via the Next.js Route Handler BFF (/api/chat).
 *
 * Emitted Events Handled:
 * - tool_start: Signals execution of one of the 5 deterministic analytical tools
 * - delta: Real-time textual chunk synthesis from frontier LLM
 * - done: Final turn audit envelope (FinOps tokens, USD/IDR cost, latency)
 * - error: Server-side budget cutoff or guardrail refusal error
 */

import { env } from "@/lib/config/env";
import type {
  ChatModelTier,
  ChatSSEToolStartEvent,
  ChatSSEDeltaEvent,
  ChatSSEDoneEvent,
  ChatSSEErrorEvent,
  ChatApiResponse,
} from "@/lib/types/chat";

export interface StreamChatOptions {
  sessionId?: string;
  query: string;
  tier?: ChatModelTier;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  signal?: AbortSignal;
  endpointUrl?: string;
  authToken?: string;
  onToolStart?: (event: ChatSSEToolStartEvent) => void;
  onDelta?: (chunk: string) => void;
  onDone?: (event: ChatSSEDoneEvent) => void;
  onError?: (event: ChatSSEErrorEvent | Error) => void;
}

export async function streamChatCompletions({
  sessionId,
  query,
  tier = "fast",
  history = [],
  signal,
  endpointUrl,
  authToken,
  onToolStart,
  onDelta,
  onDone,
  onError,
}: StreamChatOptions): Promise<void> {
  const targetUrl = endpointUrl || env.client.NEXT_PUBLIC_CHAT_STREAM_URL || "/api/chat";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream, application/json",
  };

  if (authToken) {
    headers["Authorization"] = `Bearer ${authToken}`;
  }

  const response = await fetch(targetUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      sessionId: sessionId || undefined,
      query,
      tier,
      stream: true,
      history,
    }),
    signal,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    const errorMessage =
      errorBody?.message ||
      errorBody?.error ||
      `HTTP ${response.status}: Gagal memproses permintaan analitik.`;
    const err = new Error(errorMessage);
    if (onError) onError(err);
    throw err;
  }

  const contentType = response.headers.get("content-type") || "";

  // If server responded with standard JSON (fallback or test harness envelope)
  if (contentType.includes("application/json")) {
    const data: ChatApiResponse = await response.json();
    if (data.toolCalls && data.toolCalls.length > 0 && onToolStart) {
      onToolStart({ tool: data.toolCalls[0].name });
    }
    if (data.content && onDelta) {
      onDelta(data.content);
    }
    if (onDone) {
      onDone({
        session_id: data.sessionId,
        total_tokens: data.finops?.totalTokens,
        prompt_tokens: data.finops?.promptTokens,
        completion_tokens: data.finops?.completionTokens,
        cost_usd: data.finops?.costUsd,
        cost_idr: data.finops?.costIdr,
        formatted_idr: data.finops?.formattedIdr,
        latency_ms: data.latencyMs,
        model: data.finops?.model,
        tool_calls: data.toolCalls,
      });
    }
    return;
  }

  // Handle SSE (text/event-stream)
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("ReadableStream not supported in current environment.");
  }

  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let currentEvent = "message";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
          continue;
        }

        if (line.startsWith("data:")) {
          const rawData = line.slice(5).trim();
          if (!rawData || rawData === "[DONE]") continue;

          try {
            const parsed = JSON.parse(rawData);

            switch (currentEvent) {
              case "tool_start":
                if (onToolStart) {
                  onToolStart({
                    tool: parsed.tool || parsed.name || "analytical_tool",
                    status: parsed.status || "executing",
                  });
                }
                break;

              case "delta":
                if (onDelta) {
                  const chunk = typeof parsed.content === "string" ? parsed.content : "";
                  if (chunk) onDelta(chunk);
                }
                break;

              case "done":
                if (onDone) {
                  onDone(parsed as ChatSSEDoneEvent);
                }
                break;

              case "error":
                if (onError) {
                  onError(parsed as ChatSSEErrorEvent);
                }
                break;

              default:
                // If untagged or standard message with content
                if (parsed.content && onDelta) {
                  onDelta(parsed.content);
                }
                break;
            }
          } catch {
            // Non-JSON SSE ping or keepalive comment
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
