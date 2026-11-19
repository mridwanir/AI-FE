/**
 * testClients.ts
 * High-fidelity test client adapters and simulation helpers conforming to
 * FRONTEND_MCP_AGENT_INTEGRATION.md and PROJECT.md specifications.
 * Used by Tier 3 (Pairwise) and Tier 4 (Scenarios) test suites.
 */

import EventSource from "eventsource";
import { URL } from "node:url";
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
  FinOpsCalculationResult,
} from "@/lib/types/finops";
import type {
  MCPConnectionState,
  JSONRPCRequest,
  JSONRPCResponse,
  ToolCallResult,
} from "@/lib/types/mcp";

// ============================================================================
// 1. Parameter Sanitization Helper (Section 3.2)
// ============================================================================

export function sanitizeToolArguments(
  toolName: string,
  rawArgs: Record<string, unknown>
): Record<string, unknown> {
  const args = { ...rawArgs };

  if (toolName === "get_kinerja_growth") {
    // Normalisasi 'period' menjadi 'mode'
    if (args.period && !args.mode) {
      const mapping: Record<string, string> = {
        daily: "harian",
        weekly: "mingguan",
        monthly: "bulanan",
        harian: "harian",
        mingguan: "mingguan",
        bulanan: "bulanan",
      };
      args.mode = mapping[String(args.period).toLowerCase()] || "harian";
      delete args.period;
    }
  }

  if (toolName === "get_seasonal_forecast") {
    // Tangani alias 'scenario' menjadi 'detail_level'
    if (args.scenario && !args.detail_level) {
      args.detail_level = "summary";
      delete args.scenario;
    }
  }

  if (toolName === "get_spatial_ranking") {
    const kd_wil = String(args.kd_wil || "").trim();
    if (!kd_wil || kd_wil.toLowerCase() === "all") {
      throw new Error(
        "Parameter 'kd_wil' tidak boleh 'all'. Ranking spasial hanya berlaku untuk cabang individual (misal: '20100' untuk Depok)."
      );
    }
  }

  return args;
}

// ============================================================================
// 2. High-Fidelity MCP Client (Section 2.4)
// ============================================================================

export interface TestMcpClientOptions {
  baseUrl: string;
  authToken: string;
  timeoutMs?: number;
  maxReconnectAttempts?: number;
  reconnectIntervalMs?: number;
  onStateChange?: (state: MCPConnectionState) => void;
  onError?: (error: Error) => void;
}

export class TestMcpClient {
  private baseUrl: string;
  private authToken: string;
  private timeoutMs: number;
  private maxReconnectAttempts: number;
  private reconnectIntervalMs: number;
  private onStateChange?: (state: MCPConnectionState) => void;
  private onError?: (error: Error) => void;

  private eventSource: any | null = null;
  private postMessageUrl: string | null = null;
  private state: MCPConnectionState = "DISCONNECTED";
  private requestIdCounter = 1;
  private reconnectAttempts = 0;
  private isExplicitDisconnect = false;

  private pendingRequests = new Map<
    number | string,
    {
      resolve: (data: unknown) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();

  constructor(options: TestMcpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.authToken = options.authToken;
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? 5;
    this.reconnectIntervalMs = options.reconnectIntervalMs ?? 3000;
    this.onStateChange = options.onStateChange;
    this.onError = options.onError;
  }

  public getState(): MCPConnectionState {
    return this.state;
  }

  public getConnectionState(): MCPConnectionState {
    return this.state;
  }

  public isConnected(): boolean {
    return this.state === "CONNECTED";
  }

  public getPostMessageUrl(): string | null {
    return this.postMessageUrl;
  }

  private setState(newState: MCPConnectionState): void {
    if (this.state !== newState) {
      this.state = newState;
      this.onStateChange?.(newState);
    }
  }

  public async connect(): Promise<void> {
    this.isExplicitDisconnect = false;
    this.setState(this.reconnectAttempts > 0 ? "RECONNECTING" : "CONNECTING");

    return new Promise((resolve, reject) => {
      let handshakeCompleted = false;

      if (this.eventSource) {
        this.eventSource.close();
      }

      const cleanBase = this.baseUrl.replace(/\/+$/, "");
      const sseSubpath = cleanBase.endsWith("/bestrong-ai") ? "/mcp/sse" : "/bestrong-ai/mcp/sse";
      const sseUrl = new URL(`${cleanBase}${sseSubpath}`);
      sseUrl.searchParams.set("token", this.authToken);

      this.eventSource = new EventSource(sseUrl.toString());

      // 1. Tangani event dynamic endpoint
      this.eventSource.addEventListener("endpoint", async (event: any) => {
        try {
          const rawEndpoint = event.data;
          if (rawEndpoint.startsWith("http://") || rawEndpoint.startsWith("https://")) {
            this.postMessageUrl = rawEndpoint;
          } else {
            const cleanPath = rawEndpoint.startsWith("/") ? rawEndpoint : `/${rawEndpoint}`;
            if (cleanBase.endsWith("/bestrong-ai") && cleanPath.startsWith("/bestrong-ai/")) {
              this.postMessageUrl = `${cleanBase}${cleanPath.substring("/bestrong-ai".length)}`;
            } else {
              this.postMessageUrl = `${cleanBase}${cleanPath}`;
            }
          }

          // Inisialisasi handshake JSON-RPC
          await this.sendRPC("initialize", {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            clientInfo: { name: "Bestrong-Test-Client", version: "1.0.0" },
          });

          // Kirim notifikasi initialized
          await this.sendNotification("notifications/initialized", {});

          this.setState("CONNECTED");
          this.reconnectAttempts = 0;
          if (!handshakeCompleted) {
            handshakeCompleted = true;
            resolve();
          }
        } catch (err: any) {
          const error = err instanceof Error ? err : new Error(String(err));
          if (!handshakeCompleted) {
            handshakeCompleted = true;
            reject(error);
          }
          this.handleConnectionFailure(error);
        }
      });

      // 2. Tangani event pesan SSE
      this.eventSource.addEventListener("message", (event: any) => {
        try {
          const payload: JSONRPCResponse = JSON.parse(event.data);
          if (payload.id !== undefined && this.pendingRequests.has(payload.id)) {
            const { resolve: reqResolve, reject: reqReject, timer } = this.pendingRequests.get(payload.id)!;
            clearTimeout(timer);
            this.pendingRequests.delete(payload.id);

            if (payload.error) {
              reqReject(
                new Error(`MCP RPC Error [${payload.error.code}]: ${payload.error.message}`)
              );
            } else {
              reqResolve(payload.result);
            }
          }
        } catch (parseError) {
          console.error("Gagal mengurai payload SSE JSON-RPC:", parseError, event.data);
        }
      });

      // 3. Tangani error
      this.eventSource.onerror = (evt: any) => {
        const error = new Error("Koneksi EventSource MCP mengalami kegagalan transmisi.");
        if (!handshakeCompleted) {
          handshakeCompleted = true;
          reject(error);
        }
        this.handleConnectionFailure(error);
      };
    });
  }

  private handleConnectionFailure(error: Error): void {
    this.onError?.(error);
    if (this.isExplicitDisconnect) return;

    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.postMessageUrl = null;
    this.rejectAllPendingRequests(new Error("Koneksi MCP terputus di tengah pemrosesan."));

    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      this.setState("RECONNECTING");
      const backoff = this.reconnectIntervalMs * Math.pow(1.5, this.reconnectAttempts - 1);
      setTimeout(() => {
        this.connect().catch((e) => console.warn("Percobaan reconnect gagal:", e));
      }, backoff);
    } else {
      this.setState("DISCONNECTED");
      this.onError?.(new Error("Batas maksimum percobaan koneksi ulang MCP tercapai."));
    }
  }

  private rejectAllPendingRequests(error: Error): void {
    for (const [id, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timer);
      req.reject(error);
    }
    this.pendingRequests.clear();
  }

  public async sendNotification(method: string, params: Record<string, unknown>): Promise<void> {
    if (!this.postMessageUrl) {
      throw new Error("Message endpoint belum terdeteksi. Pastikan koneksi SSE telah aktif.");
    }

    const payload = {
      jsonrpc: "2.0",
      method,
      params,
    };

    await fetch(this.postMessageUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "BeStrong-API-Key": this.authToken,
      },
      body: JSON.stringify(payload),
    });
  }

  public sendRPC<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
    const isConnecting = this.state === "CONNECTING" || this.state === "RECONNECTING";
    if (!this.postMessageUrl || (this.state !== "CONNECTED" && !(isConnecting && method === "initialize"))) {
      return Promise.reject(new Error(`Klien MCP belum terhubung ke server (State: ${this.state})`));
    }

    const id = this.requestIdCounter++;
    const payload: JSONRPCRequest = {
      jsonrpc: "2.0",
      id,
      method,
      params,
    };

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error(`Batas waktu permintaan MCP terlampaui (${this.timeoutMs} ms) untuk method: ${method}`));
        }
      }, this.timeoutMs);

      this.pendingRequests.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      fetch(this.postMessageUrl!, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "BeStrong-API-Key": this.authToken,
        },
        body: JSON.stringify(payload),
      }).then((res) => {
        if (!res.ok && res.status !== 202) {
          clearTimeout(timer);
          this.pendingRequests.delete(id);
          reject(new Error(`HTTP Error saat mengirim pesan MCP: status ${res.status}`));
        }
      }).catch((err) => {
        clearTimeout(timer);
        this.pendingRequests.delete(id);
        reject(err);
      });
    });
  }

  public async callTool<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    const cleanArgs = sanitizeToolArguments(name, args);
    const rpcResult = await this.sendRPC<ToolCallResult>("tools/call", {
      name,
      arguments: cleanArgs,
    });

    if (rpcResult.isError) {
      const errorText = rpcResult.content?.find((c) => c.type === "text")?.text || "Tool execution failed";
      throw new Error(`MCP Tool Error [${name}]: ${errorText}`);
    }

    const textContent = rpcResult.content?.find((c) => c.type === "text")?.text;
    if (!textContent) {
      throw new Error(`MCP Tool [${name}] tidak mengembalikan konten teks yang valid.`);
    }

    try {
      return JSON.parse(textContent) as T;
    } catch {
      return textContent as unknown as T;
    }
  }

  public disconnect(): void {
    this.isExplicitDisconnect = true;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.postMessageUrl = null;
    this.rejectAllPendingRequests(new Error("Koneksi MCP ditutup oleh pengguna."));
    this.setState("DISCONNECTED");
  }

  public close(): Promise<void> {
    this.disconnect();
    return Promise.resolve();
  }
}

// ============================================================================
// 3. Resilient Chat API Service with In-Memory Fallback Adapter (Section 4.4)
// ============================================================================

export class TestChatApiService {
  private baseUrl: string;
  private apiKey: string;
  private fallbackActive = false;

  // In-memory fallback stores
  private fallbackSessions = new Map<string, ChatSession>();
  private fallbackMessages = new Map<string, ChatMessage[]>();

  constructor(baseUrl: string, apiKey = "dev-mcp-key-12345") {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  public setFallbackMode(active: boolean): void {
    this.fallbackActive = active;
  }

  public isFallbackActive(): boolean {
    return this.fallbackActive;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    if (this.fallbackActive) {
      throw new Error("Fallback mode activated manually");
    }

    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const normalizedPath = (!this.baseUrl.endsWith("/bestrong-ai") && !cleanEndpoint.startsWith("/bestrong-ai"))
      ? `/bestrong-ai${cleanEndpoint}`
      : cleanEndpoint;

    const url = `${this.baseUrl}${normalizedPath}`;
    const headers = {
      "Content-Type": "application/json",
      "BeStrong-API-Key": this.apiKey,
      ...options.headers,
    };

    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Chat API Error [${res.status}] ${endpoint}: ${errorText}`);
    }
    const json = await res.json();
    return (json.data !== undefined ? json.data : json) as T;
  }

  // Sesi CRUD
  public async createSession(userId: string, title?: string): Promise<ChatSession> {
    const payload: CreateSessionDTO = {
      user_id: userId,
      title: title || "Sesi Baru",
    };

    try {
      return await this.request<ChatSession>("/api/v1/chat/sessions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    } catch (err) {
      // Activate resilient in-memory fallback adapter
      this.fallbackActive = true;
      const fallbackSession: ChatSession = {
        id: `fallback-sess-${Date.now()}`,
        user_id: userId,
        title: title || "Sesi Cadangan In-Memory",
        total_prompt_tokens: 0,
        total_completion_tokens: 0,
        total_tokens: 0,
        estimated_cost_usd: 0,
        message_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      this.fallbackSessions.set(fallbackSession.id, fallbackSession);
      this.fallbackMessages.set(fallbackSession.id, []);
      return fallbackSession;
    }
  }

  public async getSessions(userId?: string): Promise<ChatSession[]> {
    try {
      const path = userId ? `/api/v1/chat/sessions?user_id=${encodeURIComponent(userId)}` : "/api/v1/chat/sessions";
      return await this.request<ChatSession[]>(path);
    } catch {
      this.fallbackActive = true;
      let list = Array.from(this.fallbackSessions.values());
      if (userId) list = list.filter((s) => s.user_id === userId);
      return list;
    }
  }

  public async saveMessage(sessionId: string, dto: Partial<ChatMessage>): Promise<ChatMessage> {
    try {
      return await this.request<ChatMessage>(`/api/v1/chat/sessions/${sessionId}/messages`, {
        method: "POST",
        body: JSON.stringify(dto),
      });
    } catch (err) {
      // Fallback in-memory save
      this.fallbackActive = true;
      const promptTokens = Math.max(0, Number(dto.prompt_tokens || 0));
      const completionTokens = Math.max(0, Number(dto.completion_tokens || 0));
      const costCalc = calculateFinOpsCost(promptTokens, completionTokens, dto.model_name || "gpt-6-luna");

      const fallbackMsg: ChatMessage = {
        id: `fallback-msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        session_id: sessionId,
        role: dto.role || "user",
        content: dto.content || "",
        model_name: dto.model_name,
        tool_name: dto.tool_name,
        tool_payload: dto.tool_payload || null,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
        estimated_cost_usd: costCalc.totalCostUsd,
        latency_ms: dto.latency_ms || 0,
        created_at: new Date().toISOString(),
      };

      const msgs = this.fallbackMessages.get(sessionId) || [];
      msgs.push(fallbackMsg);
      this.fallbackMessages.set(sessionId, msgs);

      const session = this.fallbackSessions.get(sessionId);
      if (session) {
        session.total_prompt_tokens += promptTokens;
        session.total_completion_tokens += completionTokens;
        session.total_tokens += promptTokens + completionTokens;
        session.estimated_cost_usd = Number((session.estimated_cost_usd + costCalc.totalCostUsd).toFixed(6));
        session.message_count += 1;
        session.updated_at = fallbackMsg.created_at;
      }

      return fallbackMsg;
    }
  }

  public async getMessages(sessionId: string, limit = 50, offset = 0): Promise<ChatMessage[]> {
    try {
      return await this.request<ChatMessage[]>(
        `/api/v1/chat/sessions/${sessionId}/messages?limit=${limit}&offset=${offset}`
      );
    } catch {
      this.fallbackActive = true;
      const msgs = this.fallbackMessages.get(sessionId) || [];
      return msgs.slice(offset, offset + limit);
    }
  }

  public async getFinOpsStats(period: "24h" | "7d" | "30d" | "all" = "30d"): Promise<FinOpsStatsResponse> {
    try {
      return await this.request<FinOpsStatsResponse>(`/api/v1/chat/finops/stats?period=${period}`);
    } catch {
      this.fallbackActive = true;
      let totalPrompt = 0;
      let totalCompletion = 0;
      let totalCostUsd = 0;
      let totalMsgs = 0;

      for (const [_, sess] of this.fallbackSessions) {
        totalPrompt += sess.total_prompt_tokens;
        totalCompletion += sess.total_completion_tokens;
        totalCostUsd += sess.estimated_cost_usd;
        totalMsgs += sess.message_count;
      }

      return {
        period,
        total_sessions: this.fallbackSessions.size,
        total_messages: totalMsgs,
        total_prompt_tokens: totalPrompt,
        total_completion_tokens: totalCompletion,
        total_tokens: totalPrompt + totalCompletion,
        total_cost_usd: Number(totalCostUsd.toFixed(6)),
        total_cost_idr: Math.round(totalCostUsd * USD_TO_IDR_RATE),
        exchange_rate_usd_idr: USD_TO_IDR_RATE,
        avg_latency_ms: 120,
        latency_percentiles: { p50_ms: 100, p95_ms: 150, p99_ms: 200 },
        cost_by_model: [
          {
            model_name: "fallback-in-memory",
            inferences: totalMsgs,
            prompt_tokens: totalPrompt,
            completion_tokens: totalCompletion,
            total_tokens: totalPrompt + totalCompletion,
            cost_usd: Number(totalCostUsd.toFixed(6)),
            cost_idr: Math.round(totalCostUsd * USD_TO_IDR_RATE),
          },
        ],
      };
    }
  }
}

// ============================================================================
// 4. UI Component Contract Simulators (Section 5.2 & 5.3)
// ============================================================================

export interface DataSourceBadgeState {
  tier: "LIVE_CENTRAL" | "SNAPSHOT" | string;
  label: string;
  isLive: boolean;
  pulseClass: string;
}

export function evaluateDataSourceBadge(tier: string): DataSourceBadgeState {
  const isLive = tier === "LIVE_CENTRAL";
  return {
    tier,
    label: isLive ? "Live Samsat Terpusat" : "Snapshot Cache Terjadwal",
    isLive,
    pulseClass: isLive ? "bg-emerald-500 animate-pulse" : "bg-amber-500",
  };
}

export interface DomainRefusalCardData {
  title: string;
  message: string;
  warningText: string;
  suggestedTopics: string[];
}

export function createDomainRefusalData(): DomainRefusalCardData {
  return {
    title: "Batasan Domain Mandat Kedinasan",
    message:
      "Mohon maaf, saya adalah Asisten Khusus Sistem Pendukung Keputusan Eksekutif Bapenda Jawa Barat (BE STRONG). Mandat saya terbatas secara eksklusif pada analisis target dan realisasi Pajak Kendaraan Bermotor (PKB) Jawa Barat.",
    warningText:
      "Pertanyaan seputar topik umum (kuliner, hiburan, pemrograman umum) tidak dapat dilayani demi menjaga efisiensi operasional dan marwah kedinasan.",
    suggestedTopics: [
      "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?",
      "Cek ranking dan anomali Samsat Kota Depok",
      "Berapa proyeksi penerimaan kas PKB T+1 esok hari?",
      "Lihat estimasi shortfall dan kuota harian R4 Cibinong",
    ],
  };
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

export function formatBalonChatView(message: ChatMessage, tier?: string): BalonChatView {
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

  return {
    id: message.id,
    role: message.role,
    content: message.content,
    isAssistant,
    formattedTime: new Date(message.created_at).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    badge: tier ? evaluateDataSourceBadge(tier) : undefined,
    finopsCostFormatted,
  };
}
