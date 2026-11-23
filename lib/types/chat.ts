/**
 * lib/types/chat.ts
 * Core chat, message, session, and BFF API interface definitions.
 * Reference: FRONTEND_MCP_AGENT_INTEGRATION.md (lines 1110-1230), PROJECT.md
 */

export type ChatRole = "user" | "assistant" | "system" | "tool";

export interface ChatMessage {
  id: string; // UUID
  session_id: string; // UUID referensi ke chat_sessions
  role: ChatRole;
  content: string;
  model_name?: string;
  tool_name?: string;
  tool_payload?: Record<string, unknown> | null;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  estimated_cost_usd?: number;
  latency_ms?: number;
  created_at: string; // ISO 8601
}

export interface ChatSession {
  id: string; // UUID
  user_id: string;
  title: string;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  message_count: number;
  created_at: string; // ISO 8601
  updated_at: string; // ISO 8601
}

export interface CreateSessionDTO {
  user_id: string;
  title: string;
  metadata?: Record<string, unknown>;
}

export interface CreateMessageDTO {
  role: ChatRole;
  content: string;
  model_name?: string;
  tool_name?: string;
  tool_payload?: Record<string, unknown> | null;
  prompt_tokens?: number;
  completion_tokens?: number;
  latency_ms?: number;
}

/**
 * Model execution tier enforced by Server-Side AI Gateway:
 * - "fast": Rapid deterministic analytics with lightweight token footprint
 * - "deep": Exhaustive multi-horizon decomposition & comparative fiscal analysis
 */
export type ChatModelTier = "fast" | "deep";

/**
 * BFF Route Handler Request (/api/chat)
 */
export interface ChatApiRequest {
  sessionId?: string;
  userId?: string;
  query: string;
  tier?: ChatModelTier;
  stream?: boolean;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}

/**
 * Server-Side AI Gateway Payload (POST /api/v1/chat/completions)
 * Note: user_id is strictly derived from auth headers, not request body.
 */
export interface GoChatCompletionsRequest {
  session_id?: string;
  message: string;
  tier?: ChatModelTier;
}

/**
 * Server-Sent Events emitted by the Go Backend AI Gateway
 */
export type ChatSSEEventType = "tool_start" | "delta" | "done" | "error";

export interface ChatSSEToolStartEvent {
  tool: string;
  status?: string;
}

export interface ChatSSEDeltaEvent {
  content: string;
}

export interface ChatSSEDoneEvent {
  session_id?: string;
  total_tokens?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  cost_usd?: number;
  cost_idr?: number;
  formatted_idr?: string;
  latency_ms?: number;
  model?: string;
  tool_calls?: Array<{
    name: string;
    args?: Record<string, unknown>;
    result?: unknown;
  }>;
}

export interface ChatSSEErrorEvent {
  error: string;
  message: string;
}

/**
 * BFF Route Handler Response (/api/chat)
 */
export interface ChatApiResponse {
  sessionId: string;
  content: string;
  toolCalls?: Array<{
    name: string;
    args: Record<string, unknown>;
    result: unknown;
  }>;
  finops: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
    costIdr: number;
    formattedIdr: string;
    model: string;
  };
  latencyMs: number;
  error?: boolean;
}

/**
 * Standard Go Fiber REST Envelope
 */
export interface APIResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  error?: string;
  pagination?: {
    limit: number;
    offset: number;
    total_records: number;
  };
}
