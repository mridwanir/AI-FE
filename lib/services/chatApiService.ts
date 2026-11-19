/**
 * lib/services/chatApiService.ts
 * REST Chat CRUD & FinOps Ledger Service targeting Go Backend (:8084 / /bestrong-ai/api/v1/chat).
 * Includes resilient in-memory & localStorage fallback adapter for zero-crash frontend reliability.
 *
 * HARD GUARDRAIL: ZERO Supabase dependencies (@supabase/supabase-js is strictly forbidden).
 */

import { env } from "@/lib/config/env";
import { calculateFinOpsCost, USD_TO_IDR_RATE } from "@/lib/config/pricing";
import type {
  ChatSession,
  ChatMessage,
  CreateSessionDTO,
  CreateMessageDTO,
  ChatRole,
} from "@/lib/types/chat";
import type {
  FinOpsStatsResponse,
  ModelCostBreakdown,
  BudgetStatus,
} from "@/lib/types/finops";

export interface ChatAPIServiceOptions {
  baseUrl?: string;
  apiKey?: string;
  autoFallback?: boolean;
  timeoutMs?: number;
}

export class ChatAPIService {
  private baseUrl: string;
  private apiKey: string;
  private autoFallback: boolean;
  private timeoutMs: number;
  private fallbackActive: boolean = false;

  // Dual-layer fallback state (in-memory + browser localStorage)
  private fallbackSessions = new Map<string, ChatSession>();
  private fallbackMessages = new Map<string, ChatMessage[]>();

  private readonly STORAGE_KEY_SESSIONS = "bestrong_chat_fallback_sessions";
  private readonly STORAGE_KEY_MESSAGES = "bestrong_chat_fallback_messages";

  constructor(
    baseUrlOrOptions?: string | ChatAPIServiceOptions,
    apiKey?: string,
    options?: ChatAPIServiceOptions
  ) {
    let resolvedBaseUrl: string;
    let resolvedApiKey: string;
    let resolvedAutoFallback = true;
    let resolvedTimeoutMs = 10000;

    if (typeof baseUrlOrOptions === "object" && baseUrlOrOptions !== null) {
      resolvedBaseUrl = baseUrlOrOptions.baseUrl || env.client.NEXT_PUBLIC_CHAT_API_URL;
      resolvedApiKey = baseUrlOrOptions.apiKey || "dev-mcp-key-12345";
      resolvedAutoFallback = baseUrlOrOptions.autoFallback ?? true;
      resolvedTimeoutMs = baseUrlOrOptions.timeoutMs ?? 10000;
    } else {
      resolvedBaseUrl = baseUrlOrOptions || env.client.NEXT_PUBLIC_CHAT_API_URL;
      resolvedApiKey = apiKey || "dev-mcp-key-12345";
      resolvedAutoFallback = options?.autoFallback ?? true;
      resolvedTimeoutMs = options?.timeoutMs ?? 10000;
    }

    // Normalize base URL: strip trailing slashes and any trailing /api/v1/chat or /api/v1
    let cleanBase = resolvedBaseUrl.replace(/\/+$/, "");
    if (cleanBase.endsWith("/api/v1/chat")) {
      cleanBase = cleanBase.substring(0, cleanBase.length - "/api/v1/chat".length);
    }
    if (cleanBase.endsWith("/api/v1")) {
      cleanBase = cleanBase.substring(0, cleanBase.length - "/api/v1".length);
    }
    this.baseUrl = cleanBase.replace(/\/+$/, "");
    this.apiKey = resolvedApiKey;
    this.autoFallback = resolvedAutoFallback;
    this.timeoutMs = resolvedTimeoutMs;

    this.initLocalStorageSync();
  }

  // --- Fallback State Management ---

  public isFallbackActive(): boolean {
    return this.fallbackActive;
  }

  public setFallbackMode(active: boolean): void {
    this.fallbackActive = active;
  }

  public resetFallbackState(): void {
    this.fallbackSessions.clear();
    this.fallbackMessages.clear();
    this.fallbackActive = false;
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        localStorage.removeItem(this.STORAGE_KEY_SESSIONS);
        localStorage.removeItem(this.STORAGE_KEY_MESSAGES);
      } catch {}
    }
  }

  private initLocalStorageSync(): void {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      const storedSessions = localStorage.getItem(this.STORAGE_KEY_SESSIONS);
      if (storedSessions) {
        const parsed: ChatSession[] = JSON.parse(storedSessions);
        parsed.forEach((s) => this.fallbackSessions.set(s.id, s));
      }
      const storedMessages = localStorage.getItem(this.STORAGE_KEY_MESSAGES);
      if (storedMessages) {
        const parsed: Record<string, ChatMessage[]> = JSON.parse(storedMessages);
        Object.entries(parsed).forEach(([sessionId, msgs]) => {
          this.fallbackMessages.set(sessionId, msgs);
        });
      }
    } catch {}
  }

  private persistLocalStorage(): void {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      const sessionsArr = Array.from(this.fallbackSessions.values());
      localStorage.setItem(this.STORAGE_KEY_SESSIONS, JSON.stringify(sessionsArr));

      const msgsObj: Record<string, ChatMessage[]> = {};
      for (const [sId, msgs] of this.fallbackMessages.entries()) {
        msgsObj[sId] = msgs;
      }
      localStorage.setItem(this.STORAGE_KEY_MESSAGES, JSON.stringify(msgsObj));
    } catch {}
  }

  // --- HTTP Request Engine ---

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;

    // Nginx rewrite normalization:
    // If baseUrl does not end with /bestrong-ai and endpoint does not start with /bestrong-ai,
    // inject /bestrong-ai prefix
    const normalizedPath =
      !this.baseUrl.endsWith("/bestrong-ai") && !cleanEndpoint.startsWith("/bestrong-ai")
        ? `/bestrong-ai${cleanEndpoint}`
        : cleanEndpoint;

    const url = `${this.baseUrl}${normalizedPath}`;
    const headers = {
      "Content-Type": "application/json",
      "BeStrong-API-Key": this.apiKey,
      ...options.headers,
    };

    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });

      clearTimeout(timeoutTimer);

      if (!res.ok) {
        const errorText = await res.text();
        let errorMessage = errorText;
        try {
          const parsed = JSON.parse(errorText);
          if (parsed.error) errorMessage = parsed.error;
          else if (parsed.message) errorMessage = parsed.message;
        } catch {}

        // Semantic Client Errors (400 Bad Request, or specific 404 "Session not found")
        // must throw directly to caller to satisfy validation contracts
        if (
          res.status === 400 ||
          (res.status === 404 && errorMessage.toLowerCase().includes("session not found"))
        ) {
          throw new Error(`Chat API Error [${res.status}] ${endpoint}: ${errorMessage}`);
        }

        // Infrastructure errors (5xx server errors, 404 Route Not Found):
        // Trigger fallback if autoFallback is enabled
        if (this.autoFallback) {
          this.fallbackActive = true;
          throw new Error(`INFRASTRUCTURE_ERROR: [${res.status}] ${errorMessage}`);
        }

        throw new Error(`Chat API Error [${res.status}] ${endpoint}: ${errorMessage}`);
      }

      const json = await res.json();
      return (json && typeof json === "object" && "data" in json && json.data !== undefined
        ? json.data
        : json) as T;
    } catch (err: any) {
      clearTimeout(timeoutTimer);

      // Re-throw semantic errors
      if (
        err.message &&
        (err.message.includes("Chat API Error [400]") ||
         err.message.includes("Session not found") ||
         err.message.includes("Missing required field"))
      ) {
        throw err;
      }

      // Network errors, timeouts, or 5xx trigger fallback
      if (this.autoFallback) {
        this.fallbackActive = true;
      }
      throw err;
    }
  }

  // --- Public REST CRUD Methods ---

  /**
   * Creates a new chat session.
   * Polymorphic: supports createSession(dto) or createSession(userId, title, metadata).
   */
  public async createSession(
    userOrDto: string | CreateSessionDTO,
    title?: string,
    metadata?: Record<string, unknown>
  ): Promise<ChatSession> {
    let userId: string;
    let sessionTitle: string;
    let sessionMetadata: Record<string, unknown> | undefined;

    if (typeof userOrDto === "object" && userOrDto !== null) {
      userId = userOrDto.user_id;
      sessionTitle = userOrDto.title || "Sesi Baru";
      sessionMetadata = userOrDto.metadata;
    } else {
      userId = userOrDto;
      sessionTitle = title || "Sesi Baru";
      sessionMetadata = metadata;
    }

    if (!userId || typeof userId !== "string" || userId.trim() === "") {
      throw new Error("Missing required field 'user_id'");
    }

    const payload: CreateSessionDTO = {
      user_id: userId,
      title: sessionTitle,
      ...(sessionMetadata ? { metadata: sessionMetadata } : {}),
    };

    if (!this.fallbackActive) {
      try {
        return await this.request<ChatSession>("/api/v1/chat/sessions", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } catch (err: any) {
        if (!this.fallbackActive) throw err;
      }
    }

    // Fallback: In-memory & LocalStorage session creation
    const now = new Date().toISOString();
    const fallbackSession: ChatSession = {
      id: `fallback-sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      user_id: userId,
      title: sessionTitle,
      total_prompt_tokens: 0,
      total_completion_tokens: 0,
      total_tokens: 0,
      estimated_cost_usd: 0,
      message_count: 0,
      created_at: now,
      updated_at: now,
    };

    this.fallbackSessions.set(fallbackSession.id, fallbackSession);
    this.fallbackMessages.set(fallbackSession.id, []);
    this.persistLocalStorage();
    return fallbackSession;
  }

  /**
   * Retrieves chat sessions with optional user_id filter and pagination.
   */
  public async getSessions(userId?: string, limit?: number, offset?: number): Promise<ChatSession[]> {
    if (!this.fallbackActive) {
      try {
        const queryParams = new URLSearchParams();
        if (userId) queryParams.set("user_id", userId);
        if (limit !== undefined) queryParams.set("limit", String(limit));
        if (offset !== undefined) queryParams.set("offset", String(offset));

        const queryStr = queryParams.toString() ? `?${queryParams.toString()}` : "";
        return await this.request<ChatSession[]>(`/api/v1/chat/sessions${queryStr}`);
      } catch (err: any) {
        if (!this.fallbackActive) throw err;
      }
    }

    // Fallback: In-memory session retrieval
    let list = Array.from(this.fallbackSessions.values());
    if (userId) {
      list = list.filter((s) => s.user_id === userId);
    }
    // Sort descending by created_at
    list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const start = offset || 0;
    const end = limit !== undefined ? start + limit : undefined;
    return list.slice(start, end);
  }

  /**
   * Deletes a chat session and its associated messages.
   */
  public async deleteSession(sessionId: string): Promise<boolean> {
    if (!sessionId || typeof sessionId !== "string") return false;

    if (!this.fallbackActive && !sessionId.startsWith("fallback-sess")) {
      try {
        await this.request<{ success: boolean }>(`/api/v1/chat/sessions/${sessionId}`, {
          method: "DELETE",
        });
        // Also clean up fallback state if present
        this.fallbackSessions.delete(sessionId);
        this.fallbackMessages.delete(sessionId);
        this.persistLocalStorage();
        return true;
      } catch (err: any) {
        if (!this.fallbackActive) throw err;
      }
    }

    // Fallback: delete from local memory & storage
    this.fallbackSessions.delete(sessionId);
    this.fallbackMessages.delete(sessionId);
    this.persistLocalStorage();
    return true;
  }

  /**
   * Persists a chat message (user prompt or assistant narrative with FinOps usage metrics).
   */
  public async saveMessage(
    sessionId: string,
    message: Partial<ChatMessage> | CreateMessageDTO
  ): Promise<ChatMessage> {
    if (!message || !message.role || !message.content) {
      throw new Error("Missing required fields 'role' or 'content'");
    }

    if (!this.fallbackActive && !sessionId.startsWith("fallback-sess")) {
      try {
        return await this.request<ChatMessage>(`/api/v1/chat/sessions/${sessionId}/messages`, {
          method: "POST",
          body: JSON.stringify(message),
        });
      } catch (err: any) {
        if (!this.fallbackActive) throw err;
      }
    }

    // Fallback: In-memory message persistence & FinOps ledger computation
    this.fallbackActive = true;
    const promptTokens = Math.max(0, Number(message.prompt_tokens || 0));
    const completionTokens = Math.max(0, Number(message.completion_tokens || 0));
    const totalTokens = promptTokens + completionTokens;

    const costCalc = calculateFinOpsCost(
      promptTokens,
      completionTokens,
      message.model_name || "gpt-6-luna"
    );

    const now = new Date().toISOString();
    const fallbackMsg: ChatMessage = {
      id: `fallback-msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      session_id: sessionId,
      role: message.role as ChatRole,
      content: message.content,
      model_name: message.model_name,
      tool_name: message.tool_name,
      tool_payload: message.tool_payload || null,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
      estimated_cost_usd: costCalc.totalCostUsd,
      latency_ms: Number(message.latency_ms || 0),
      created_at: now,
    };

    const msgs = this.fallbackMessages.get(sessionId) || [];
    msgs.push(fallbackMsg);
    this.fallbackMessages.set(sessionId, msgs);

    const session = this.fallbackSessions.get(sessionId);
    if (session) {
      session.total_prompt_tokens += promptTokens;
      session.total_completion_tokens += completionTokens;
      session.total_tokens += totalTokens;
      session.estimated_cost_usd = Number((session.estimated_cost_usd + costCalc.totalCostUsd).toFixed(6));
      session.message_count += 1;
      session.updated_at = now;
    }

    this.persistLocalStorage();
    return fallbackMsg;
  }

  /**
   * Retrieves messages for a session with pagination.
   */
  public async getMessages(sessionId: string, limit = 50, offset = 0): Promise<ChatMessage[]> {
    if (!this.fallbackActive && !sessionId.startsWith("fallback-sess")) {
      try {
        return await this.request<ChatMessage[]>(
          `/api/v1/chat/sessions/${sessionId}/messages?limit=${limit}&offset=${offset}`
        );
      } catch (err: any) {
        if (!this.fallbackActive) throw err;
      }
    }

    // Fallback: In-memory messages pagination
    const msgs = this.fallbackMessages.get(sessionId) || [];
    return msgs.slice(offset, offset + limit);
  }

  /**
   * Retrieves aggregated FinOps token metrics and IDR currency ledger.
   */
  public async getFinOpsStats(period = "30d"): Promise<FinOpsStatsResponse> {
    if (!this.fallbackActive) {
      try {
        return await this.request<FinOpsStatsResponse>(`/api/v1/chat/finops/stats?period=${encodeURIComponent(period)}`);
      } catch (err: any) {
        if (!this.fallbackActive) throw err;
      }
    }

    // Fallback: In-memory FinOps ledger aggregation
    let totalPrompt = 0;
    let totalCompletion = 0;
    let totalCostUsd = 0;
    let totalMessages = 0;

    for (const [_, sess] of this.fallbackSessions) {
      totalPrompt += sess.total_prompt_tokens;
      totalCompletion += sess.total_completion_tokens;
      totalCostUsd += sess.estimated_cost_usd;
      totalMessages += sess.message_count;
    }

    const totalTokens = totalPrompt + totalCompletion;
    const roundedUsd = Number(totalCostUsd.toFixed(6));
    const totalCostIdr = Math.round(totalCostUsd * USD_TO_IDR_RATE);

    const costByModel: ModelCostBreakdown[] = [
      {
        model_name: "gpt-6-luna",
        inferences: totalMessages,
        prompt_tokens: totalPrompt,
        completion_tokens: totalCompletion,
        total_tokens: totalTokens,
        cost_usd: roundedUsd,
        cost_idr: totalCostIdr,
      },
    ];

    const budgetStatus: BudgetStatus = {
      monthly_budget_usd: 150.0,
      spent_usd: roundedUsd,
      remaining_usd: Number((150.0 - roundedUsd).toFixed(4)),
      burn_rate_pct: Number(((roundedUsd / 150.0) * 100).toFixed(2)),
      status: "NORMAL",
    };

    return {
      period,
      total_sessions: this.fallbackSessions.size,
      total_messages: totalMessages,
      total_prompt_tokens: totalPrompt,
      total_completion_tokens: totalCompletion,
      total_tokens: totalTokens,
      total_cost_usd: roundedUsd,
      total_cost_idr: totalCostIdr,
      exchange_rate_usd_idr: USD_TO_IDR_RATE,
      avg_latency_ms: 120,
      latency_percentiles: { p50_ms: 100, p95_ms: 150, p99_ms: 200 },
      cost_by_model: costByModel,
      budget_status: budgetStatus,
      generated_at: new Date().toISOString(),
    };
  }
}

// Default singleton instance for direct application usage
export const chatApiService = new ChatAPIService();
export default chatApiService;
