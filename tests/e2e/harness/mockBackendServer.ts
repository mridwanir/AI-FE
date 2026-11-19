/**
 * mockBackendServer.ts
 * In-process HTTP Mock Server for Go Fiber BE STRONG Backend.
 * Handles:
 * - Dynamic port (0) binding
 * - SSE Transport endpoint: GET /bestrong-ai/mcp/sse?token=... emitting 'endpoint' and 'message'
 * - JSON-RPC Messages endpoint: POST /bestrong-ai/mcp/messages?sessionId=...
 * - 5 Analytical MCP Tools (get_executive_insight, get_multi_horizon_forecast, get_seasonal_forecast, get_kinerja_growth, get_spatial_ranking)
 * - Enforces parameter validation rules (rejects 'all' kd_wil on get_spatial_ranking, validates mode on get_kinerja_growth)
 * - REST CRUD endpoints: /api/v1/chat/sessions, /messages, /finops/stats with standard Go Fiber envelopes
 * - Programmable error simulation: 429 rate limit backoff, 500 errors, network failures, latency, request history
 */

import * as http from "node:http";
import { URL } from "node:url";
import * as crypto from "node:crypto";

export interface RequestLogEntry {
  timestamp: string;
  method: string;
  url: string;
  path: string;
  query: Record<string, string>;
  headers: http.IncomingHttpHeaders;
  body?: any;
}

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
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  latency_ms: number;
  created_at: string;
}

export interface MockSimulationOptions {
  networkFailure?: boolean | { pattern?: RegExp | string };
  rateLimit?: {
    statusCode?: number;
    retryAfterSeconds?: number;
    count?: number; // how many requests to reject
  };
  serverError?: {
    statusCode?: number;
    message?: string;
    count?: number;
  };
  delayMs?: number;
}

export type ToolHandler = (args: Record<string, unknown>) => Promise<unknown> | unknown;
export type RestHandler = (req: http.IncomingMessage, res: http.ServerResponse, body?: any) => Promise<void> | void;

export class MockBackendServer {
  private server: http.Server | null = null;
  private port = 0;
  private baseUrl = "";
  private defaultAuthToken = "dev-mcp-key-12345";

  // State storage
  private sessions = new Map<string, ChatSession>();
  private messages = new Map<string, ChatMessage[]>();
  private requestHistory: RequestLogEntry[] = [];
  private callCounts = new Map<string, number>();

  // Active SSE connections: sessionId -> ServerResponse
  private sseConnections = new Map<string, http.ServerResponse>();

  // Programmable overrides & simulations
  private simulation: MockSimulationOptions = {};
  private toolHandlers = new Map<string, ToolHandler>();
  private restOverrides = new Map<string, RestHandler>();

  constructor(authToken = "dev-mcp-key-12345") {
    this.defaultAuthToken = authToken;
  }

  public getPort(): number {
    return this.port;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getRequestHistory(): RequestLogEntry[] {
    return [...this.requestHistory];
  }

  public clearHistory(): void {
    this.requestHistory = [];
    this.callCounts.clear();
  }

  public getCallCount(key: string): number {
    return this.callCounts.get(key) || 0;
  }

  private incrementCallCount(key: string): void {
    this.callCounts.set(key, (this.callCounts.get(key) || 0) + 1);
  }

  public simulateNetworkFailure(pattern?: RegExp | string): void {
    this.simulation.networkFailure = pattern ? { pattern } : true;
  }

  public simulateRateLimit(retryAfterSeconds = 2, count = 1, statusCode = 429): void {
    this.simulation.rateLimit = { statusCode, retryAfterSeconds, count };
  }

  public simulateServerError(statusCode = 500, message = "Internal Server Error", count = 1): void {
    this.simulation.serverError = { statusCode, message, count };
  }

  public simulateDelay(delayMs: number): void {
    this.simulation.delayMs = delayMs;
  }

  public setToolHandler(toolName: string, handler: ToolHandler): void {
    this.toolHandlers.set(toolName, handler);
  }

  public removeToolHandler(toolName: string): void {
    this.toolHandlers.delete(toolName);
  }

  public setRestOverride(method: string, path: string, handler: RestHandler): void {
    this.restOverrides.set(`${method.toUpperCase()} ${path}`, handler);
  }

  public clearSimulation(): void {
    this.simulation = {};
    this.toolHandlers.clear();
    this.restOverrides.clear();
  }

  public resetState(): void {
    this.sessions.clear();
    this.messages.clear();
    this.clearHistory();
    this.clearSimulation();
    for (const [_, res] of this.sseConnections) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    this.sseConnections.clear();
  }

  public async start(desiredPort = 0): Promise<{ port: number; url: string }> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        await this.handleRequest(req, res);
      });

      this.server.on("error", (err) => {
        reject(err);
      });

      this.server.listen(desiredPort, "127.0.0.1", () => {
        const addr = this.server?.address();
        if (typeof addr === "object" && addr) {
          this.port = addr.port;
          this.baseUrl = `http://127.0.0.1:${this.port}`;
          resolve({ port: this.port, url: this.baseUrl });
        } else {
          reject(new Error("Unable to obtain server address"));
        }
      });
    });
  }

  public async stop(): Promise<void> {
    return new Promise((resolve) => {
      // Close all SSE connections
      for (const [_, res] of this.sseConnections) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      this.sseConnections.clear();

      if (this.server) {
        this.server.close(() => {
          this.server = null;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  private async parseRequestBody(req: http.IncomingMessage): Promise<any> {
    return new Promise((resolve) => {
      let data = "";
      req.on("data", (chunk) => {
        data += chunk;
      });
      req.on("end", () => {
        if (!data) return resolve(undefined);
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(data);
        }
      });
    });
  }

  private setCorsHeaders(res: http.ServerResponse): void {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, BeStrong-API-Key, X-Requested-With");
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    this.setCorsHeaders(res);

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || "/", `http://127.0.0.1:${this.port}`);
    const pathname = parsedUrl.pathname;
    const method = req.method || "GET";

    const queryObj: Record<string, string> = {};
    for (const [k, v] of parsedUrl.searchParams.entries()) {
      queryObj[k] = v;
    }

    const body = method !== "GET" && method !== "HEAD" ? await this.parseRequestBody(req) : undefined;

    // Log request
    const logEntry: RequestLogEntry = {
      timestamp: new Date().toISOString(),
      method,
      url: req.url || "/",
      path: pathname,
      query: queryObj,
      headers: req.headers,
      body,
    };
    this.requestHistory.push(logEntry);
    this.incrementCallCount(`${method} ${pathname}`);

    // Simulation checks: Network Failure
    if (this.simulation.networkFailure) {
      let shouldFail = true;
      if (typeof this.simulation.networkFailure === "object" && this.simulation.networkFailure.pattern) {
        const pat = this.simulation.networkFailure.pattern;
        shouldFail = typeof pat === "string" ? pathname.includes(pat) : pat.test(pathname);
      }
      if (shouldFail) {
        req.socket.destroy();
        return;
      }
    }

    // Simulation checks: Rate Limit 429
    if (this.simulation.rateLimit && (this.simulation.rateLimit.count === undefined || this.simulation.rateLimit.count > 0)) {
      if (this.simulation.rateLimit.count !== undefined) {
        this.simulation.rateLimit.count--;
      }
      const code = this.simulation.rateLimit.statusCode || 429;
      const retryAfter = this.simulation.rateLimit.retryAfterSeconds || 2;
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfter),
      });
      res.end(
        JSON.stringify({
          success: false,
          error: "Rate limit exceeded (HTTP 429). Please retry later.",
        })
      );
      return;
    }

    // Simulation checks: Server Error 500
    if (this.simulation.serverError && (this.simulation.serverError.count === undefined || this.simulation.serverError.count > 0)) {
      if (this.simulation.serverError.count !== undefined) {
        this.simulation.serverError.count--;
      }
      const code = this.simulation.serverError.statusCode || 500;
      const msg = this.simulation.serverError.message || "Simulated Internal Server Error";
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: msg }));
      return;
    }

    // Delay simulation
    if (this.simulation.delayMs && this.simulation.delayMs > 0) {
      await new Promise((r) => setTimeout(r, this.simulation.delayMs));
    }

    // Check REST override
    const overrideKey = `${method} ${pathname}`;
    if (this.restOverrides.has(overrideKey)) {
      return this.restOverrides.get(overrideKey)!(req, res, body);
    }

    // Normalization: Nginx rewrites /bestrong-ai/api/* -> /api/*
    const normalizedPath = pathname.startsWith("/bestrong-ai/api/")
      ? pathname.replace("/bestrong-ai/api/", "/api/")
      : pathname;

    // Route matching
    try {
      // 1. MCP SSE Handshake
      if ((pathname === "/bestrong-ai/mcp/sse" || pathname === "/mcp/sse") && method === "GET") {
        return this.handleMcpSse(req, res, queryObj);
      }

      // 2. MCP JSON-RPC Messages
      if ((pathname === "/bestrong-ai/mcp/messages" || pathname === "/mcp/messages") && method === "POST") {
        return this.handleMcpMessages(req, res, queryObj, body);
      }

      // 3. REST API CRUD: Sessions
      if (normalizedPath === "/api/v1/chat/sessions") {
        if (method === "POST") return this.handleCreateSession(req, res, body);
        if (method === "GET") return this.handleGetSessions(req, res, queryObj);
      }

      // 4. REST API CRUD: Messages
      const messagesMatch = normalizedPath.match(/^\/api\/v1\/chat\/sessions\/([^/]+)\/messages$/);
      if (messagesMatch) {
        const sessionId = messagesMatch[1];
        if (method === "POST") return this.handleSaveMessage(req, res, sessionId, body);
        if (method === "GET") return this.handleGetMessages(req, res, sessionId, queryObj);
      }

      // 5. REST API CRUD: FinOps Stats
      if (normalizedPath === "/api/v1/chat/finops/stats" && method === "GET") {
        return this.handleGetFinOpsStats(req, res, queryObj);
      }

      // 404 Fallback
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: `Route not found: ${method} ${pathname}` }));
    } catch (err: any) {
      console.error("Mock server error handling request:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: false, error: err.message || "Internal server error" }));
      }
    }
  }

  // --- MCP Handlers ---

  private handleMcpSse(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    query: Record<string, string>
  ): void {
    // Check auth token
    const token =
      query.token ||
      query.api_key ||
      req.headers["bestrong-api-key"] ||
      (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : "");

    if (token !== this.defaultAuthToken) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized: Invalid or missing BeStrong MCP token" }));
      return;
    }

    const sessionId = crypto.randomUUID();

    // SSE Headers
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Origin": "*",
    });

    this.sseConnections.set(sessionId, res);

    req.on("close", () => {
      this.sseConnections.delete(sessionId);
    });

    // Emit initial 'endpoint' event as specified in FRONTEND_MCP_AGENT_INTEGRATION.md
    const endpointPayload = `/bestrong-ai/mcp/messages?sessionId=${sessionId}`;
    res.write(`event: endpoint\ndata: ${endpointPayload}\n\n`);
  }

  private async handleMcpMessages(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    query: Record<string, string>,
    body: any
  ): Promise<void> {
    const sessionId = query.sessionId;
    if (!sessionId || !this.sseConnections.has(sessionId)) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid or inactive sessionId for MCP messages" }));
      return;
    }

    const sseRes = this.sseConnections.get(sessionId)!;

    // Acknowledge HTTP POST with 202 Accepted
    res.writeHead(202, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ accepted: true }));

    if (!body || typeof body !== "object") return;

    const { jsonrpc, id, method, params } = body;
    if (jsonrpc !== "2.0") return;

    // Dispatch JSON-RPC Method
    if (method === "initialize") {
      const response = {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: "bestrong-mcp-server",
            version: "1.5.0",
          },
        },
      };
      sseRes.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
      return;
    }

    if (method === "notifications/initialized") {
      // Notification acknowledgment; no response required
      return;
    }

    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};

      this.incrementCallCount(`tool:${toolName}`);

      try {
        let toolResult: unknown;

        // Custom tool override check
        if (this.toolHandlers.has(toolName)) {
          toolResult = await this.toolHandlers.get(toolName)!(toolArgs);
        } else {
          toolResult = await this.executeBuiltinTool(toolName, toolArgs);
        }

        const rpcReply = {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: typeof toolResult === "string" ? toolResult : JSON.stringify(toolResult),
              },
            ],
            isError: false,
          },
        };
        sseRes.write(`event: message\ndata: ${JSON.stringify(rpcReply)}\n\n`);
      } catch (err: any) {
        const errorReply = {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: err.message || "Tool execution failed",
              },
            ],
            isError: true,
          },
        };
        sseRes.write(`event: message\ndata: ${JSON.stringify(errorReply)}\n\n`);
      }
      return;
    }

    // Unknown method
    const unknownMethodReply = {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`,
      },
    };
    sseRes.write(`event: message\ndata: ${JSON.stringify(unknownMethodReply)}\n\n`);
  }

  // --- Deterministic Built-in MCP Tools ---

  private async executeBuiltinTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case "get_executive_insight": {
        const kd_wil = String(args.kd_wil || "all");
        const isDepok = kd_wil === "20100";
        return {
          kd_wil,
          nama_wilayah: isDepok ? "KOTA DEPOK" : "PROVINSI JAWA BARAT",
          klaster: isDepok ? "K1" : "PROVINSI",
          tanggal_data: "2026-11-18 10:30:00",
          data_source_tier: "LIVE_CENTRAL",
          target_tahunan_rp: isDepok ? 485000000000 : 9850000000000,
          target_tahunan_formatted: isDepok ? "Rp 485,00 Miliar" : "Rp 9,85 Triliun",
          realisasi_kumulatif_rp: isDepok ? 380450000000 : 7725000000000,
          realisasi_kumulatif_formatted: isDepok ? "Rp 380,45 Miliar" : "Rp 7,73 Triliun",
          persentase_capaian: 78.44,
          status_capaian: "WARNING",
          label_status_resmi: "Kategori Waspada (Perlu Akselerasi)",
          estimasi_akhir_tahun_rp: isDepok ? 445200000000 : 9045000000000,
          estimasi_akhir_tahun_formatted: isDepok ? "Rp 445,20 Miliar" : "Rp 9,05 Triliun",
          estimasi_akhir_tahun_persen: 91.79,
          potensi_shortfall_rp: isDepok ? 39800000000 : 805000000000,
          potensi_shortfall_formatted: isDepok ? "Rp 39,80 Miliar" : "Rp 805,00 Miliar",
          sisa_hari_kerja: 35,
          target_harian_minimal_rp: isDepok ? 2987142857 : 23000000000,
          target_harian_minimal_formatted: isDepok ? "Rp 2,99 Miliar" : "Rp 23,00 Miliar",
          kuota_unit_r4_per_hari: isDepok ? 312 : 3450,
          kuota_unit_r2_per_hari: isDepok ? 1450 : 16200,
        };
      }

      case "get_multi_horizon_forecast": {
        const kd_wil = String(args.kd_wil || "all");
        const horizon = String(args.horizon || "all");
        return {
          kd_wil,
          horizon_requested: horizon,
          forecast_date: "2026-11-18",
          projections: {
            tomorrow: {
              horizon: "T+1",
              projected_revenue_rp: 3120000000,
              projected_revenue_formatted: "Rp 3,12 Miliar",
              projected_kbm_r4: 320,
              projected_kbm_r2: 1510,
              confidence_level_pct: 94.5,
            },
            next_week: {
              horizon: "W+1",
              projected_revenue_rp: 18500000000,
              projected_revenue_formatted: "Rp 18,50 Miliar",
              confidence_level_pct: 89.2,
            },
            month_close: {
              horizon: "M",
              projected_revenue_rp: 82000000000,
              projected_revenue_formatted: "Rp 82,00 Miliar",
              target_month_rp: 89000000000,
              projected_gap_rp: -7000000000,
              projected_gap_formatted: "-Rp 7,00 Miliar",
            },
          },
          intraday_pacing: {
            morning_ratio_pct: 62.4,
            afternoon_ratio_pct: 37.6,
            velocity_assessment: "STABLE",
          },
        };
      }

      case "get_seasonal_forecast": {
        const kd_wil = String(args.kd_wil || "all");
        return {
          kd_wil,
          model_name: "Holt-Winters 5Y Seasonal Decomposition",
          evaluated_at: "2026-11-18",
          scenarios: {
            conservative: {
              projected_final_rp: 445200000000,
              projected_final_formatted: "Rp 445,20 Miliar",
              achievement_pct: 91.79,
              shortfall_rp: 39800000000,
            },
            optimistic: {
              projected_final_rp: 489500000000,
              projected_final_formatted: "Rp 489,50 Miliar",
              achievement_pct: 100.93,
              shortfall_rp: 0,
            },
          },
          ktmdu_recovery: {
            target_quota_units: 42000,
            potential_revenue_rp: 18900000000,
            potential_revenue_formatted: "Rp 18,90 Miliar",
          },
          trend_direction: "UPWARD_PEAK_Q4",
        };
      }

      case "get_kinerja_growth": {
        // Enforce parameter rules: valid mode & date required
        const validModes = ["harian", "mingguan", "bulanan"];
        const mode = String(args.mode || "").toLowerCase();
        const date = String(args.date || "");

        if (!mode || !validModes.includes(mode)) {
          throw new Error(
            `Parameter 'mode' tidak valid: '${args.mode}'. Nilai wajib berupa: 'harian', 'mingguan', atau 'bulanan'.`
          );
        }

        if (!date) {
          throw new Error("Parameter 'date' wajib diisi dalam format ISO (YYYY-MM-DD atau YYYY-MM).");
        }

        return {
          mode,
          date,
          kd_wil: args.kd_wil || "all",
          growth_yoy: {
            kbm_volume_pct: 4.82,
            pkb_revenue_pct: 7.15,
            volume_trend: "POSITIVE",
            revenue_trend: "EXPANSION",
          },
          kinerja_category: "Kategori Aman (Sesuai Target / On Track)",
          momentum_score: 82.4,
        };
      }

      case "get_spatial_ranking": {
        // Enforce parameter rules: rejects 'all' kd_wil
        const kd_wil = String(args.kd_wil || "").trim();
        if (!kd_wil || kd_wil.toLowerCase() === "all") {
          throw new Error(
            "Parameter 'kd_wil' tidak boleh 'all'. Ranking spasial hanya berlaku untuk cabang individual (misal: '20100' untuk Depok)."
          );
        }

        return {
          kd_wil,
          nama_wilayah: kd_wil === "20100" ? "KOTA DEPOK" : `CABANG ${kd_wil}`,
          klaster: "K1",
          rankings: {
            provinsi: { rank: 4, total: 35, percentile: 88.5 },
            korwil: { rank: 1, total: 6, percentile: 100 },
            klaster: { rank: 2, total: 8, percentile: 75 },
          },
          cluster_comparison: {
            cluster_avg_achievement_pct: 75.12,
            branch_achievement_pct: 78.44,
            gap_to_avg_pct: 3.32,
            relative_status: "ABOVE_AVERAGE",
          },
          blind_spot_warning: false,
        };
      }

      default:
        throw new Error(`Unknown analytical tool: ${name}`);
    }
  }

  // --- REST Handlers ---

  private handleCreateSession(req: http.IncomingMessage, res: http.ServerResponse, body: any): void {
    if (!body || !body.user_id) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: "Missing required field 'user_id'" }));
      return;
    }

    const sessionId = crypto.randomUUID();
    const now = new Date().toISOString();

    const session: ChatSession = {
      id: sessionId,
      user_id: body.user_id,
      title: body.title || "Sesi Baru",
      total_prompt_tokens: 0,
      total_completion_tokens: 0,
      total_tokens: 0,
      estimated_cost_usd: 0,
      message_count: 0,
      created_at: now,
      updated_at: now,
    };

    this.sessions.set(sessionId, session);
    this.messages.set(sessionId, []);

    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        success: true,
        message: "Sesi chat berhasil diinisialisasi",
        data: session,
      })
    );
  }

  private handleGetSessions(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    query: Record<string, string>
  ): void {
    let sessionList = Array.from(this.sessions.values());
    if (query.user_id) {
      sessionList = sessionList.filter((s) => s.user_id === query.user_id);
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        success: true,
        message: "Daftar sesi berhasil diambil",
        data: sessionList,
      })
    );
  }

  private handleSaveMessage(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    sessionId: string,
    body: any
  ): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: `Session not found: ${sessionId}` }));
      return;
    }

    if (!body || !body.role || !body.content) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: "Missing required fields 'role' or 'content'" }));
      return;
    }

    const promptTokens = Math.max(0, Number(body.prompt_tokens || 0));
    const completionTokens = Math.max(0, Number(body.completion_tokens || 0));
    const totalTokens = promptTokens + completionTokens;

    // Pricing calculation ($0.15 / $0.60 per 1M default for Luna/Flash)
    const costUsd = Number(((promptTokens * 0.15 + completionTokens * 0.6) / 1_000_000).toFixed(6));

    const messageId = crypto.randomUUID();
    const now = new Date().toISOString();

    const message: ChatMessage = {
      id: messageId,
      session_id: sessionId,
      role: body.role,
      content: body.content,
      model_name: body.model_name,
      tool_name: body.tool_name,
      tool_payload: body.tool_payload || null,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
      estimated_cost_usd: costUsd,
      latency_ms: Number(body.latency_ms || 0),
      created_at: now,
    };

    // Update session stats
    session.total_prompt_tokens += promptTokens;
    session.total_completion_tokens += completionTokens;
    session.total_tokens += totalTokens;
    session.estimated_cost_usd = Number((session.estimated_cost_usd + costUsd).toFixed(6));
    session.message_count += 1;
    session.updated_at = now;

    const sessionMessages = this.messages.get(sessionId) || [];
    sessionMessages.push(message);
    this.messages.set(sessionId, sessionMessages);

    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        success: true,
        message: "Pesan chat berhasil disimpan",
        data: message,
      })
    );
  }

  private handleGetMessages(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    sessionId: string,
    query: Record<string, string>
  ): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: `Session not found: ${sessionId}` }));
      return;
    }

    const sessionMessages = this.messages.get(sessionId) || [];
    const limit = query.limit ? parseInt(query.limit, 10) : 50;
    const offset = query.offset ? parseInt(query.offset, 10) : 0;

    const paginated = sessionMessages.slice(offset, offset + limit);

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        success: true,
        message: "Riwayat pesan berhasil diambil",
        data: paginated,
        pagination: {
          limit,
          offset,
          total_records: sessionMessages.length,
        },
      })
    );
  }

  private handleGetFinOpsStats(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    query: Record<string, string>
  ): void {
    let totalPrompt = 0;
    let totalCompletion = 0;
    let totalTokens = 0;
    let totalCostUsd = 0;
    let totalMessages = 0;

    for (const [_, session] of this.sessions) {
      totalPrompt += session.total_prompt_tokens;
      totalCompletion += session.total_completion_tokens;
      totalTokens += session.total_tokens;
      totalCostUsd += session.estimated_cost_usd;
      totalMessages += session.message_count;
    }

    const exchangeRate = 16400;
    const totalCostIdr = Math.round(totalCostUsd * exchangeRate);

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        success: true,
        message: "Statistik FinOps berhasil diambil",
        data: {
          period: query.period || "30d",
          total_sessions: this.sessions.size,
          total_messages: totalMessages,
          total_prompt_tokens: totalPrompt,
          total_completion_tokens: totalCompletion,
          total_tokens: totalTokens,
          total_cost_usd: Number(totalCostUsd.toFixed(6)),
          total_cost_idr: totalCostIdr,
          exchange_rate_usd_idr: exchangeRate,
          avg_latency_ms: 780,
          latency_percentiles: {
            p50_ms: 650,
            p95_ms: 1150,
            p99_ms: 1420,
          },
          cost_by_model: [
            {
              model_name: "gpt-6-luna",
              inferences: totalMessages,
              prompt_tokens: totalPrompt,
              completion_tokens: totalCompletion,
              total_tokens: totalTokens,
              cost_usd: Number(totalCostUsd.toFixed(6)),
              cost_idr: totalCostIdr,
            },
          ],
          budget_status: {
            monthly_budget_usd: 150.0,
            spent_usd: Number(totalCostUsd.toFixed(6)),
            remaining_usd: Number((150.0 - totalCostUsd).toFixed(6)),
            burn_rate_pct: Number(((totalCostUsd / 150.0) * 100).toFixed(2)),
            status: "NORMAL",
          },
          generated_at: new Date().toISOString(),
        },
      })
    );
  }
}
