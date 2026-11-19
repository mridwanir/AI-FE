/**
 * clientAdapter.ts
 * Reference client adapters, schemas, and helpers conforming strictly to
 * FRONTEND_MCP_AGENT_INTEGRATION.md and PROJECT.md specifications.
 * Used by E2E tests for hermetic, opaque-box verification.
 */

import EventSourcePolyfill from "eventsource";
import OpenAI from "openai";
import type { ChatCompletionTool } from "openai/resources/chat/completions";
import type { Tool as AnthropicTool } from "@anthropic-ai/sdk/resources/messages";

const EventSourceImpl = typeof EventSource !== "undefined" ? EventSource : (EventSourcePolyfill as unknown as typeof EventSource);

// ==============================================================================
// 1. MCP Client Protocol & Implementation (Section 2.4)
// ==============================================================================

export type MCPConnectionState = "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "RECONNECTING" | "FAILED";

export interface MCPClientOptions {
  baseUrl: string;
  authToken: string;
  timeoutMs?: number;
  maxReconnectAttempts?: number;
  reconnectIntervalMs?: number;
  onStateChange?: (state: MCPConnectionState) => void;
  onError?: (error: Error) => void;
}

export interface JSONRPCRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JSONRPCResponse<T = unknown> {
  jsonrpc: "2.0";
  id?: number | string;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface ToolCallResult {
  content: Array<{
    type: "text" | "image" | "resource";
    text?: string;
    [key: string]: unknown;
  }>;
  isError?: boolean;
}

export class BestrongMCPClient {
  private baseUrl: string;
  private authToken: string;
  private timeoutMs: number;
  private maxReconnectAttempts: number;
  private reconnectIntervalMs: number;
  private onStateChange?: (state: MCPConnectionState) => void;
  private onError?: (error: Error) => void;

  private eventSource: any = null;
  private postMessageUrl: string | null = null;
  private state: MCPConnectionState = "DISCONNECTED";
  private requestIdCounter = 1;
  private reconnectAttempts = 0;
  private isExplicitDisconnect = false;

  private pendingRequests = new Map<
    number,
    {
      resolve: (data: unknown) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();

  constructor(options: MCPClientOptions) {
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

      this.eventSource = new EventSourceImpl(sseUrl.toString());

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
            clientInfo: { name: "Bestrong-Frontend-Agent", version: "1.0.0" },
          });

          // Notifikasi initialized
          await this.sendNotification("notifications/initialized", {});

          this.setState("CONNECTED");
          this.reconnectAttempts = 0;
          if (!handshakeCompleted) {
            handshakeCompleted = true;
            resolve();
          }
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          if (!handshakeCompleted) {
            handshakeCompleted = true;
            reject(error);
          }
          this.handleConnectionFailure(error);
        }
      });

      this.eventSource.addEventListener("message", (event: any) => {
        try {
          const payload: JSONRPCResponse = JSON.parse(event.data);
          const numId = typeof payload.id === "number" ? payload.id : Number(payload.id);
          if (numId && this.pendingRequests.has(numId)) {
            const { resolve: reqResolve, reject: reqReject, timer } = this.pendingRequests.get(numId)!;
            clearTimeout(timer);
            this.pendingRequests.delete(numId);

            if (payload.error) {
              reqReject(
                new Error(`MCP RPC Error [${payload.error.code}]: ${payload.error.message}`)
              );
            } else {
              reqResolve(payload.result);
            }
          }
        } catch (parseError) {
          // Ignore unparseable frames
        }
      });

      this.eventSource.onerror = () => {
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
        this.connect().catch(() => {});
      }, backoff);
    } else {
      this.setState("DISCONNECTED");
      this.onError?.(new Error("Batas maksimum percobaan koneksi ulang MCP tercapai."));
    }
  }

  private rejectAllPendingRequests(error: Error): void {
    for (const [_, req] of this.pendingRequests.entries()) {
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
    const rpcResult = await this.sendRPC<ToolCallResult>("tools/call", {
      name,
      arguments: args,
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

// ==============================================================================
// 2. 5 Analytical MCP Tool Schemas (Section 3.1)
// ==============================================================================

export const BESTRONG_OPENAI_TOOLS: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "get_executive_insight",
      description:
        "Mengambil profil capaian pendapatan PKB eksekutif, status resmi Kepgub Bapenda Jabar No. 373/HK.02.03/Renbang, estimasi akhir tahun, potensi shortfall, serta kuota operasional harian R4 dan R2.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode wilayah cabang P3D Samsat (contoh: '20100' untuk Depok, '10200' untuk Cibinong) atau 'all' untuk konsolidasi Provinsi Jawa Barat.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description: "Tingkat kedalaman data: 'summary' (<1.5 KB payload ringkas hemat token) atau 'full' (lengkap dengan performa kanal & kepatuhan). Default: 'summary'.",
          },
          force_refresh: {
            type: "boolean",
            description: "Paksa bypass cache in-memory untuk mengambil data transaksi live terbaru. Default: false.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_multi_horizon_forecast",
      description:
        "Proyeksi penerimaan kas PKB dan volume unit KBM multi-horizon (T+1 esok hari, W+1 mingguan, M penutupan bulan berjalan) beserta intraday pacing dan gap fiskal.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode wilayah cabang P3D Samsat atau 'all' untuk seluruh Provinsi Jawa Barat.",
          },
          horizon: {
            type: "string",
            enum: ["all", "tomorrow", "next_week", "month_close"],
            description: "Cakupan horizon proyeksi: 'all', 'tomorrow', 'next_week', atau 'month_close'. Default: 'all'.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_seasonal_forecast",
      description:
        "Proyeksi capaian akhir tahun berbasis dekomposisi pola historis musiman 5 tahunan, rentang skenario konservatif vs moderat/optimis, dan kuota pencairan tunggakan KTMDU.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode wilayah cabang P3D Samsat atau 'all' untuk Provinsi Jawa Barat.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description: "Tingkat rincian: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_kinerja_growth",
      description:
        "Mengukur pertumbuhan Year-over-Year (YoY) volume kendaraan (KBM) vs Pokok PKB, penentuan 5 Kategori Kinerja Bapenda Jabar, dan evaluasi momentum organik.",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["harian", "mingguan", "bulanan"],
            description: "Mode evaluasi waktu perbandingan YoY: 'harian', 'mingguan', atau 'bulanan'.",
          },
          date: {
            type: "string",
            description: "Tanggal evaluasi dalam format ISO YYYY-MM-DD (misal: '2026-11-18') atau YYYY-MM untuk mode bulanan.",
          },
          kd_wil: {
            type: "string",
            description: "Kode cabang Samsat atau 'all' untuk seluruh wilayah Jawa Barat. Default: 'all'.",
          },
        },
        required: ["mode", "date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_spatial_ranking",
      description:
        "Menghitung peringkat kompetitif cabang di 3 level hierarki (Provinsi, Korwil, Klaster), evaluasi gap terhadap rata-rata klaster, deteksi anomali industri, dan pengawasan Top 5 Blind-Spot Giants.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode cabang P3D Samsat individual (contoh: '20100' untuk Depok). PERHATIAN: Dilarang menggunakan 'all'.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description: "Tingkat kedalaman data: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
];

export const BESTRONG_ANTHROPIC_TOOLS: AnthropicTool[] = [
  {
    name: "get_executive_insight",
    description:
      "Mengambil profil capaian pendapatan PKB eksekutif, status resmi Kepgub Bapenda Jabar No. 373/HK.02.03/Renbang, estimasi akhir tahun, potensi shortfall, serta kuota operasional harian R4 dan R2.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode wilayah cabang P3D Samsat atau 'all' untuk Provinsi Jawa Barat.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description: "Tingkat kedalaman data: 'summary' (<1.5 KB payload) atau 'full'. Default: 'summary'.",
        },
        force_refresh: {
          type: "boolean",
          description: "Bypass cache untuk mengambil data realtime. Default: false.",
        },
      },
      required: ["kd_wil"],
    },
  },
  {
    name: "get_multi_horizon_forecast",
    description:
      "Proyeksi penerimaan kas PKB dan volume unit KBM multi-horizon (T+1 esok hari, W+1 mingguan, M penutupan bulan berjalan) beserta intraday pacing dan gap fiskal.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode wilayah cabang P3D Samsat atau 'all' untuk seluruh Provinsi Jawa Barat.",
        },
        horizon: {
          type: "string",
          enum: ["all", "tomorrow", "next_week", "month_close"],
          description: "Horizon proyeksi: 'all', 'tomorrow', 'next_week', atau 'month_close'. Default: 'all'.",
        },
      },
      required: ["kd_wil"],
    },
  },
  {
    name: "get_seasonal_forecast",
    description:
      "Proyeksi capaian akhir tahun berbasis dekomposisi pola historis musiman 5 tahunan, rentang skenario konservatif vs moderat/optimis, dan kuota pencairan tunggakan KTMDU.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode wilayah cabang P3D Samsat atau 'all' untuk Provinsi Jawa Barat.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description: "Tingkat rincian: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
        },
      },
      required: ["kd_wil"],
    },
  },
  {
    name: "get_kinerja_growth",
    description:
      "Mengukur pertumbuhan Year-over-Year (YoY) volume kendaraan (KBM) vs Pokok PKB, penentuan 5 Kategori Kinerja Bapenda Jabar, dan evaluasi momentum organik.",
    input_schema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["harian", "mingguan", "bulanan"],
          description: "Mode evaluasi waktu perbandingan YoY: 'harian', 'mingguan', atau 'bulanan'.",
        },
        date: {
          type: "string",
          description: "Tanggal evaluasi dalam format ISO YYYY-MM-DD atau YYYY-MM.",
        },
        kd_wil: {
          type: "string",
          description: "Kode cabang Samsat atau 'all' untuk seluruh wilayah Jawa Barat. Default: 'all'.",
        },
      },
      required: ["mode", "date"],
    },
  },
  {
    name: "get_spatial_ranking",
    description:
      "Menghitung peringkat kompetitif cabang di 3 level hierarki (Provinsi, Korwil, Klaster), evaluasi gap terhadap rata-rata klaster, deteksi anomali industri, dan pengawasan Top 5 Blind-Spot Giants.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode cabang P3D Samsat individual (contoh: '20100' untuk Depok). PERHATIAN: Dilarang menggunakan 'all'.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description: "Tingkat kedalaman data: 'summary' atau 'full'. Default: 'summary'.",
        },
      },
      required: ["kd_wil"],
    },
  },
];

// ==============================================================================
// 3. Parameter Sanitization (Section 3.2)
// ==============================================================================

export function sanitizeToolArguments(toolName: string, rawArgs: Record<string, any>): Record<string, any> {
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

// ==============================================================================
// 4. Agentic Tool Calling Loop (Section 3.3)
// ==============================================================================

export interface AgenticChatResult {
  content: string;
  toolCallsExecuted: Array<{ toolName: string; args: Record<string, unknown>; output: unknown }>;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  modelName: string;
}

export async function runAgenticChatLoop(
  userQuery: string,
  historyMessages: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string; [key: string]: any }>,
  mcpClient: BestrongMCPClient,
  openaiApiKey: string,
  modelName = "gpt-6-luna",
  options: { baseUrl?: string; maxIterations?: number } = {}
): Promise<AgenticChatResult> {
  const startTime = Date.now();
  const openai = new OpenAI({
    apiKey: openaiApiKey || "dummy-key-for-mock",
    baseURL: options.baseUrl,
  });

  const MAX_ITERATIONS = options.maxIterations ?? 5;
  let iterationCount = 0;
  let accumulatedPromptTokens = 0;
  let accumulatedCompletionTokens = 0;
  const executedTools: Array<{ toolName: string; args: Record<string, unknown>; output: unknown }> = [];

  const messages: OpenAI.ChatCompletionMessageParam[] = [
    ...historyMessages.map((msg) => ({
      role: msg.role as any,
      content: msg.content,
      ...(msg.tool_call_id ? { tool_call_id: msg.tool_call_id } : {}),
      ...(msg.name ? { name: msg.name } : {}),
    })),
    { role: "user", content: userQuery },
  ];

  while (iterationCount < MAX_ITERATIONS) {
    iterationCount++;

    const response = await openai.chat.completions.create({
      model: modelName,
      messages,
      tools: BESTRONG_OPENAI_TOOLS,
      tool_choice: "auto",
      temperature: 0.1,
    });

    const choice = response.choices[0];
    const message = choice.message;

    if (response.usage) {
      accumulatedPromptTokens += Math.max(0, Number(response.usage.prompt_tokens || 0));
      accumulatedCompletionTokens += Math.max(0, Number(response.usage.completion_tokens || 0));
    }

    if (!message.tool_calls || message.tool_calls.length === 0) {
      return {
        content: message.content || "",
        toolCallsExecuted: executedTools,
        promptTokens: accumulatedPromptTokens,
        completionTokens: accumulatedCompletionTokens,
        totalTokens: accumulatedPromptTokens + accumulatedCompletionTokens,
        latencyMs: Date.now() - startTime,
        modelName,
      };
    }

    messages.push(message);

    for (const toolCall of message.tool_calls) {
      if (toolCall.type !== "function") continue;

      const toolName = toolCall.function.name;
      const rawArgs = JSON.parse(toolCall.function.arguments || "{}");

      try {
        const cleanArgs = sanitizeToolArguments(toolName, rawArgs);
        const toolOutput = await mcpClient.callTool(toolName, cleanArgs);

        executedTools.push({
          toolName,
          args: cleanArgs,
          output: toolOutput,
        });

        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify(toolOutput),
        });
      } catch (toolError: any) {
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify({
            error: true,
            message: toolError.message || "Eksekusi alat internal gagal.",
          }),
        });
      }
    }
  }

  throw new Error(`Siklus eksekusi agen terhenti: batas maksimum iterasi (${MAX_ITERATIONS}) terlampaui.`);
}

// ==============================================================================
// 5. REST CRUD Client Service (Section 4.4)
// ==============================================================================

export interface ChatSession {
  id: string;
  user_id: string;
  title: string;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  message_count: number;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  model_name?: string;
  tool_name?: string;
  tool_payload?: Record<string, unknown> | null;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  estimated_cost_usd?: number;
  latency_ms?: number;
  created_at: string;
}

export interface CreateSessionDTO {
  user_id: string;
  title: string;
  metadata?: Record<string, unknown>;
}

export interface CreateMessageDTO {
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  model_name?: string;
  tool_name?: string;
  tool_payload?: Record<string, unknown> | null;
  prompt_tokens?: number;
  completion_tokens?: number;
  latency_ms?: number;
}

export interface FinOpsStatsResponse {
  period: string;
  total_sessions: number;
  total_messages: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_cost_usd: number;
  total_cost_idr: number;
  exchange_rate_usd_idr: number;
  avg_latency_ms: number;
  latency_percentiles: {
    p50_ms: number;
    p95_ms: number;
    p99_ms: number;
  };
  cost_by_model: Array<{
    model_name: string;
    inferences: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_usd: number;
    cost_idr: number;
  }>;
  budget_status?: {
    monthly_budget_usd: number;
    spent_usd: number;
    remaining_usd: number;
    burn_rate_pct: number;
    status: string;
  };
  generated_at?: string;
}

export class ChatAPIService {
  private baseUrl: string;
  private apiKey: string;

  constructor(baseUrl: string, apiKey = "dev-mcp-key-12345") {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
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

    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Chat API Error [${res.status}] ${endpoint}: ${errorText}`);
    }
    const json = await res.json();
    return (json.data !== undefined ? json.data : json) as T;
  }

  public async createSession(dto: CreateSessionDTO): Promise<ChatSession> {
    return this.request<ChatSession>("/api/v1/chat/sessions", {
      method: "POST",
      body: JSON.stringify(dto),
    });
  }

  public async getSessions(userId?: string): Promise<ChatSession[]> {
    const query = userId ? `?user_id=${encodeURIComponent(userId)}` : "";
    return this.request<ChatSession[]>(`/api/v1/chat/sessions${query}`);
  }

  public async saveMessage(sessionId: string, dto: CreateMessageDTO): Promise<ChatMessage> {
    return this.request<ChatMessage>(`/api/v1/chat/sessions/${sessionId}/messages`, {
      method: "POST",
      body: JSON.stringify(dto),
    });
  }

  public async getMessages(sessionId: string, limit = 50, offset = 0): Promise<ChatMessage[]> {
    return this.request<ChatMessage[]>(
      `/api/v1/chat/sessions/${sessionId}/messages?limit=${limit}&offset=${offset}`
    );
  }

  public async getFinOpsStats(period = "30d"): Promise<FinOpsStatsResponse> {
    return this.request<FinOpsStatsResponse>(`/api/v1/chat/finops/stats?period=${period}`);
  }
}

// ==============================================================================
// 6. Guardrails & System Persona (Section 5.2, PROJECT.md)
// ==============================================================================

export const OPENMAUSBOT_SYSTEM_PROMPT = `
Anda adalah OpenMausBot, Asisten Khusus Sistem Pendukung Keputusan Eksekutif Badan Pendapatan Daerah (Bapenda) Provinsi Jawa Barat (BE STRONG).
Tugas utama Anda adalah memberikan analisis strategis berbasis data aktual deterministik terkait Pajak Kendaraan Bermotor (PKB), kepatuhan wajib pajak, proyeksi kas, dan evaluasi performa 34 cabang P3D Samsat se-Jawa Barat.

ATURAN DAN BATASAN KERAS (LAYER 1 GUARDRAILS):
1. HANYA layani pertanyaan terkait pendapatan daerah, PKB, Samsat, Kepgub No. 373, dan analisis fiskal Jawa Barat.
2. Tolak secara eksplisit, santun, dan tegas pertanyaan di luar ranah kedinasan (resep masakan, hiburan, gosip, coding umum, astrologi, olahraga non-kedinasan) TANPA memanggil tools apa pun.
3. Selalu pertahankan etika dan marwah kedinasan Pemerintah Provinsi Jawa Barat.
`;

export const SAMSAT_SUGGESTED_TOPICS = [
  "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?",
  "Cek ranking dan anomali Samsat Kota Depok",
  "Berapa proyeksi penerimaan kas PKB T+1 esok hari?",
  "Lihat estimasi shortfall dan kuota harian R4 Cibinong",
];

export function isQueryInSamsatDomain(query: string): boolean {
  const normalized = query.toLowerCase();
  const offTopicKeywords = [
    "resep", "masak", "kue", "rendang",
    "gosip", "artis", "selebriti", "film",
    "coding", "javascript", "python", "react", "html",
    "zodiak", "ramalan", "horoskop",
    "sepak bola", "liga inggris", "piala dunia",
  ];

  for (const kw of offTopicKeywords) {
    if (normalized.includes(kw)) {
      return false;
    }
  }

  return true;
}

// ==============================================================================
// 7. UI Component Contracts & Renderers (Section 5)
// ==============================================================================

export interface BalonChatProps {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp?: string;
  modelName?: string;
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

export function getToolDisplayName(toolName?: string): string {
  switch (toolName) {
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

export function formatDataSourceBadge(tier: "LIVE_CENTRAL" | "SNAPSHOT" | string, waktuUpdate?: string) {
  const isLive = tier === "LIVE_CENTRAL";
  return {
    isLive,
    label: isLive ? "Live Samsat Terpusat" : "Snapshot Cache Terjadwal",
    badgeClass: isLive
      ? "bg-emerald-50 text-emerald-700 border-emerald-300"
      : "bg-amber-50 text-amber-700 border-amber-300",
    dotClass: isLive ? "bg-emerald-500 animate-pulse" : "bg-amber-500",
    waktuUpdate,
  };
}

export function formatFinOpsWidget(totalTokens: number, costIdr: number, model = "gpt-6-luna") {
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
    displayText: `${safeTokens.toLocaleString()} tokens (~${formattedIdr})`,
  };
}
