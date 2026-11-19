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
 * BFF Route Handler Request (/api/chat)
 */
export interface ChatApiRequest {
  sessionId?: string;
  userId?: string;
  query: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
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
