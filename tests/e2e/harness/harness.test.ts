/**
 * harness.test.ts
 * Self-test suite verifying the testHarness, mockBackendServer, and mockLlmServer.
 */

import { describe, it, beforeAll, afterAll, beforeEach, afterEach, expect } from "./testHarness";
import { MockBackendServer } from "./mockBackendServer";
import {
  MockLlmServer,
  createMockOpenAICompletion,
  createMockAnthropicMessage,
  createMockRefusalResponse,
  createMockStreamingChunks,
} from "./mockLlmServer";

describe("Test Harness Core Infrastructure Verification", () => {
  describe("Assertions & Matchers Engine", () => {
    it("should correctly assert strict equality (.toBe & .not.toBe)", () => {
      expect(42).toBe(42);
      expect("bapenda").toBe("bapenda");
      expect(true).toBe(true);
      expect(false).not.toBe(true);
      expect("live").not.toBe("snapshot");
    });

    it("should correctly assert deep equality (.toEqual & .not.toEqual)", () => {
      const obj1 = { kd_wil: "20100", klaster: "K1", items: [1, 2, 3] };
      const obj2 = { kd_wil: "20100", klaster: "K1", items: [1, 2, 3] };
      const obj3 = { kd_wil: "20100", klaster: "K2", items: [1, 2, 3] };

      expect(obj1).toEqual(obj2);
      expect(obj1).not.toEqual(obj3);
    });

    it("should correctly assert defined, undefined, null, truthy, and falsy", () => {
      expect("defined").toBeDefined();
      expect(undefined).toBeUndefined();
      expect(null).toBeNull();
      expect(1).toBeTruthy();
      expect("text").toBeTruthy();
      expect(0).toBeFalsy();
      expect("").toBeFalsy();
      expect(null).toBeFalsy();
      expect(undefined).toBeFalsy();
    });

    it("should correctly assert numeric comparisons and precision", () => {
      expect(100).toBeGreaterThan(50);
      expect(100).toBeGreaterThanOrEqual(100);
      expect(50).toBeLessThan(100);
      expect(50).toBeLessThanOrEqual(50);
      expect(0.1 + 0.2).toBeCloseTo(0.3, 2);
    });

    it("should correctly assert collections and properties", () => {
      expect(["depok", "cibinong", "bandung"]).toContain("depok");
      expect("Badan Pendapatan Daerah").toContain("Pendapatan");
      expect(["a", "b", "c"]).toHaveLength(3);
      expect("hello").toHaveLength(5);

      const session = {
        id: "sess-1",
        meta: { role: "admin", active: true },
      };
      expect(session).toHaveProperty("id", "sess-1");
      expect(session).toHaveProperty("meta.role", "admin");
      expect(session).toHaveProperty("meta.active", true);
    });

    it("should correctly assert regex and string matching (.toMatch)", () => {
      expect("Kategori Aman (Sesuai Target / On Track)").toMatch(/On Track/);
      expect("Kepgub No. 373/HK.02.03/Renbang").toMatch("373");
    });

    it("should correctly assert function errors (.toThrow)", () => {
      const failingFn = () => {
        throw new Error("Invalid kd_wil: 'all' is forbidden");
      };
      expect(failingFn).toThrow("forbidden");
      expect(failingFn).toThrow(/all/);

      const safeFn = () => 123;
      expect(safeFn).not.toThrow();
    });

    it("should correctly assert async rejections (.rejects.toThrow)", async () => {
      const rejectingPromise = Promise.reject(new Error("Network timeout after 10000ms"));
      await expect(rejectingPromise).rejects.toThrow("timeout");

      const resolvingPromise = Promise.resolve("success");
      await expect(resolvingPromise).resolves.toBe("success");
    });
  });

  describe("Lifecycle Hooks Execution Order", () => {
    let hookTrace: string[] = [];

    beforeAll(() => {
      hookTrace.push("beforeAll");
    });

    afterAll(() => {
      hookTrace.push("afterAll");
      expect(hookTrace).toContain("beforeAll");
      expect(hookTrace).toContain("beforeEach");
      expect(hookTrace).toContain("test1");
      expect(hookTrace).toContain("afterEach");
    });

    beforeEach(() => {
      hookTrace.push("beforeEach");
    });

    afterEach(() => {
      hookTrace.push("afterEach");
    });

    it("records lifecycle order for test 1", () => {
      hookTrace.push("test1");
      expect(hookTrace).toContain("beforeAll");
      expect(hookTrace).toContain("beforeEach");
    });

    it("records lifecycle order for test 2", () => {
      hookTrace.push("test2");
      expect(hookTrace).toContain("test1");
    });
  });
});

describe("Mock Go Fiber Backend Server Verification", () => {
  let backend: MockBackendServer;
  let serverUrl: string;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const { url } = await backend.start(0);
    serverUrl = url;
  });

  afterAll(async () => {
    await backend.stop();
  });

  beforeEach(() => {
    backend.resetState();
  });

  describe("SSE Handshake & Dynamic Discovery", () => {
    it("should open SSE stream and emit dynamic endpoint event", async () => {
      const sseRes = await fetch(`${serverUrl}/bestrong-ai/mcp/sse?token=dev-mcp-key-12345`);
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get("content-type")).toContain("text/event-stream");

      const reader = sseRes.body?.getReader();
      expect(reader).toBeDefined();

      const { value } = await reader!.read();
      const text = new TextDecoder().decode(value);

      expect(text).toContain("event: endpoint");
      expect(text).toContain("/bestrong-ai/mcp/messages?sessionId=");

      reader!.cancel();
    });

    it("should reject SSE connection with invalid auth token", async () => {
      const sseRes = await fetch(`${serverUrl}/bestrong-ai/mcp/sse?token=invalid-secret-key`);
      expect(sseRes.status).toBe(401);
    });
  });

  describe("JSON-RPC 2.0 Multiplexing & 5 MCP Tools", () => {
    let sseReader: ReadableStreamDefaultReader<Uint8Array>;
    let sessionId: string;
    let postMessageUrl: string;

    beforeEach(async () => {
      const sseRes = await fetch(`${serverUrl}/bestrong-ai/mcp/sse?token=dev-mcp-key-12345`);
      sseReader = sseRes.body!.getReader();
      const { value } = await sseReader.read();
      const text = new TextDecoder().decode(value);
      const match = text.match(/data:\s*([^\r\n]+)/);
      postMessageUrl = `${serverUrl}${match![1]}`;
      const urlObj = new URL(postMessageUrl);
      sessionId = urlObj.searchParams.get("sessionId")!;
    });

    afterEach(() => {
      sseReader.cancel();
    });

    it("handles initialize handshake and notifications/initialized", async () => {
      // Send initialize request
      const initReq = {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      };

      const postRes = await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(initReq),
      });
      expect(postRes.status).toBe(202);

      // Read JSON-RPC response from SSE stream
      const { value } = await sseReader.read();
      const sseChunk = new TextDecoder().decode(value);
      expect(sseChunk).toContain("event: message");
      expect(sseChunk).toContain('"protocolVersion":"2024-11-05"');
      expect(sseChunk).toContain('"bestrong-mcp-server"');

      // Send notification
      const notifReq = { jsonrpc: "2.0", method: "notifications/initialized" };
      const notifRes = await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(notifReq),
      });
      expect(notifRes.status).toBe(202);
    });

    it("Tool 1: get_executive_insight returns valid DTO (<1.5 KB) with Kepgub status", async () => {
      const toolReq = {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "get_executive_insight",
          arguments: { kd_wil: "20100", detail_level: "summary" },
        },
      };

      await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toolReq),
      });

      const { value } = await sseReader.read();
      const sseChunk = new TextDecoder().decode(value);
      const dataLine = sseChunk.split("\n").find((l) => l.startsWith("data: "));
      const rpcReply = JSON.parse(dataLine!.replace("data: ", ""));

      expect(rpcReply.id).toBe(10);
      expect(rpcReply.result.isError).toBe(false);

      const dto = JSON.parse(rpcReply.result.content[0].text);
      expect(dto.kd_wil).toBe("20100");
      expect(dto.nama_wilayah).toBe("KOTA DEPOK");
      expect(dto.data_source_tier).toBe("LIVE_CENTRAL");
      expect(dto.label_status_resmi).toContain("Kategori Waspada");
      expect(dto.estimasi_akhir_tahun_persen).toBeGreaterThan(90);
    });

    it("Tool 2: get_multi_horizon_forecast returns multi-horizon projections", async () => {
      const toolReq = {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "get_multi_horizon_forecast",
          arguments: { kd_wil: "all", horizon: "all" },
        },
      };

      await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toolReq),
      });

      const { value } = await sseReader.read();
      const sseChunk = new TextDecoder().decode(value);
      const dataLine = sseChunk.split("\n").find((l) => l.startsWith("data: "));
      const rpcReply = JSON.parse(dataLine!.replace("data: ", ""));

      const dto = JSON.parse(rpcReply.result.content[0].text);
      expect(dto.kd_wil).toBe("all");
      expect(dto.projections.tomorrow.horizon).toBe("T+1");
      expect(dto.projections.month_close.horizon).toBe("M");
    });

    it("Tool 3: get_seasonal_forecast returns conservative and optimistic scenarios", async () => {
      const toolReq = {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "get_seasonal_forecast",
          arguments: { kd_wil: "all" },
        },
      };

      await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toolReq),
      });

      const { value } = await sseReader.read();
      const sseChunk = new TextDecoder().decode(value);
      const dataLine = sseChunk.split("\n").find((l) => l.startsWith("data: "));
      const rpcReply = JSON.parse(dataLine!.replace("data: ", ""));

      const dto = JSON.parse(rpcReply.result.content[0].text);
      expect(dto.scenarios.conservative.achievement_pct).toBeDefined();
      expect(dto.scenarios.optimistic.achievement_pct).toBeGreaterThan(100);
      expect(dto.ktmdu_recovery.target_quota_units).toBeGreaterThan(0);
    });

    it("Tool 4: get_kinerja_growth enforces valid mode ('harian'/'mingguan'/'bulanan') & date", async () => {
      // Valid call
      const validReq = {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "get_kinerja_growth",
          arguments: { mode: "harian", date: "2026-11-18" },
        },
      };

      await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validReq),
      });

      const { value: val1 } = await sseReader.read();
      const chunk1 = new TextDecoder().decode(val1);
      const dataLine1 = chunk1.split("\n").find((l) => l.startsWith("data: "));
      const rpcReply1 = JSON.parse(dataLine1!.replace("data: ", ""));
      expect(rpcReply1.result.isError).toBe(false);

      // Invalid call: invalid mode "daily" (unsanitized)
      const invalidReq = {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "get_kinerja_growth",
          arguments: { mode: "daily", date: "2026-11-18" },
        },
      };

      await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(invalidReq),
      });

      const { value: val2 } = await sseReader.read();
      const chunk2 = new TextDecoder().decode(val2);
      const dataLine2 = chunk2.split("\n").find((l) => l.startsWith("data: "));
      const rpcReply2 = JSON.parse(dataLine2!.replace("data: ", ""));
      expect(rpcReply2.result.isError).toBe(true);
      expect(rpcReply2.result.content[0].text).toContain("Parameter 'mode' tidak valid");
    });

    it("Tool 5: get_spatial_ranking strictly rejects 'all' kd_wil", async () => {
      // Attempting 'all' kd_wil must fail
      const rejectReq = {
        jsonrpc: "2.0",
        id: 15,
        method: "tools/call",
        params: {
          name: "get_spatial_ranking",
          arguments: { kd_wil: "all" },
        },
      };

      await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rejectReq),
      });

      const { value: val1 } = await sseReader.read();
      const chunk1 = new TextDecoder().decode(val1);
      const dataLine1 = chunk1.split("\n").find((l) => l.startsWith("data: "));
      const rpcReply1 = JSON.parse(dataLine1!.replace("data: ", ""));
      expect(rpcReply1.result.isError).toBe(true);
      expect(rpcReply1.result.content[0].text).toContain("tidak boleh 'all'");

      // Valid call with individual branch "20100" (Kota Depok)
      const validReq = {
        jsonrpc: "2.0",
        id: 16,
        method: "tools/call",
        params: {
          name: "get_spatial_ranking",
          arguments: { kd_wil: "20100" },
        },
      };

      await fetch(postMessageUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validReq),
      });

      const { value: val2 } = await sseReader.read();
      const chunk2 = new TextDecoder().decode(val2);
      const dataLine2 = chunk2.split("\n").find((l) => l.startsWith("data: "));
      const rpcReply2 = JSON.parse(dataLine2!.replace("data: ", ""));
      expect(rpcReply2.result.isError).toBe(false);
      const dto = JSON.parse(rpcReply2.result.content[0].text);
      expect(dto.nama_wilayah).toBe("KOTA DEPOK");
      expect(dto.rankings.provinsi.rank).toBe(4);
    });
  });

  describe("REST CRUD Chat & FinOps Ledger Endpoints", () => {
    it("manages session lifecycle and message audit persistence", async () => {
      // 1. Create session
      const createRes = await fetch(`${serverUrl}/api/v1/chat/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: "pimpinan-bapenda-01",
          title: "Evaluasi Pacing Q4",
        }),
      });
      expect(createRes.status).toBe(201);
      const createJson = await createRes.json();
      expect(createJson.success).toBe(true);
      const sessionId = createJson.data.id;
      expect(sessionId).toBeDefined();

      // 2. Save user message
      const msgRes1 = await fetch(`${serverUrl}/api/v1/chat/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "user",
          content: "Bagaimana realisasi PKB hari ini?",
        }),
      });
      expect(msgRes1.status).toBe(201);

      // 3. Save assistant message with FinOps tokens
      const msgRes2 = await fetch(`${serverUrl}/api/v1/chat/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "assistant",
          content: "Realisasi PKB saat ini berada di angka Rp 7,73 Triliun.",
          model_name: "gpt-6-luna",
          tool_name: "get_executive_insight",
          prompt_tokens: 1200,
          completion_tokens: 300,
          latency_ms: 840,
        }),
      });
      expect(msgRes2.status).toBe(201);
      const msg2Json = await msgRes2.json();
      expect(msg2Json.data.total_tokens).toBe(1500);
      expect(msg2Json.data.estimated_cost_usd).toBeGreaterThan(0);

      // 4. Retrieve message history
      const listRes = await fetch(`${serverUrl}/api/v1/chat/sessions/${sessionId}/messages`);
      expect(listRes.status).toBe(200);
      const listJson = await listRes.json();
      expect(listJson.data).toHaveLength(2);
      expect(listJson.pagination.total_records).toBe(2);

      // 5. Check FinOps aggregate stats
      const statsRes = await fetch(`${serverUrl}/api/v1/chat/finops/stats`);
      expect(statsRes.status).toBe(200);
      const statsJson = await statsRes.json();
      expect(statsJson.data.total_prompt_tokens).toBe(1200);
      expect(statsJson.data.total_completion_tokens).toBe(300);
      expect(statsJson.data.total_cost_idr).toBeGreaterThan(0);
      expect(statsJson.data.exchange_rate_usd_idr).toBe(16400);
    });
  });

  describe("Programmable Simulations (Error & Rate Limit)", () => {
    it("simulates HTTP 429 rate limit with Retry-After header", async () => {
      backend.simulateRateLimit(3, 1);

      const res = await fetch(`${serverUrl}/api/v1/chat/sessions`, {
        method: "GET",
      });
      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe("3");

      // Next request should succeed as count was 1
      const res2 = await fetch(`${serverUrl}/api/v1/chat/sessions`, {
        method: "GET",
      });
      expect(res2.status).toBe(200);
    });

    it("simulates HTTP 500 server error", async () => {
      backend.simulateServerError(500, "Database cluster down", 1);

      const res = await fetch(`${serverUrl}/api/v1/chat/finops/stats`);
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error).toBe("Database cluster down");
    });

    it("records request history accurately", async () => {
      backend.clearHistory();
      await fetch(`${serverUrl}/api/v1/chat/finops/stats`);

      const history = backend.getRequestHistory();
      expect(history).toHaveLength(1);
      expect(history[0].method).toBe("GET");
      expect(history[0].path).toBe("/api/v1/chat/finops/stats");
      expect(backend.getCallCount("GET /api/v1/chat/finops/stats")).toBe(1);
    });
  });
});

describe("Mock LLM Server Verification", () => {
  let llmServer: MockLlmServer;
  let llmBaseUrl: string;

  beforeAll(async () => {
    llmServer = new MockLlmServer();
    const { url } = await llmServer.start(0);
    llmBaseUrl = url;
  });

  afterAll(async () => {
    await llmServer.stop();
  });

  beforeEach(() => {
    llmServer.clearQueue();
    llmServer.clearHistory();
  });

  it("generates OpenAI mock completions with tool calls", () => {
    const payload = createMockOpenAICompletion({
      toolCalls: [{ name: "get_executive_insight", arguments: { kd_wil: "20100" } }],
      promptTokens: 1000,
      completionTokens: 150,
      model: "gpt-6-luna",
    });

    expect(payload.model).toBe("gpt-6-luna");
    expect(payload.choices[0].finish_reason).toBe("tool_calls");
    expect(payload.choices[0].message.tool_calls).toHaveLength(1);
    expect(payload.usage.total_tokens).toBe(1150);
  });

  it("generates Anthropic mock messages", () => {
    const payload = createMockAnthropicMessage({
      toolCalls: [{ name: "get_executive_insight", input: { kd_wil: "all" } }],
      model: "claude-3-7-sonnet",
    });

    expect(payload.model).toBe("claude-3-7-sonnet");
    expect(payload.stop_reason).toBe("tool_use");
    expect(payload.content[0].type).toBe("tool_use");
  });

  it("generates Layer 1 Guardrail domain refusal responses with minimal token usage", () => {
    const refusal = createMockRefusalResponse();
    expect(refusal.choices[0].message.content).toContain("BE STRONG");
    expect(refusal.choices[0].message.tool_calls).toBeUndefined();
    expect(refusal.usage.total_tokens).toBeLessThan(200);
  });

  it("generates streaming SSE chunks", () => {
    const chunks = createMockStreamingChunks("Evaluasi pendapatan PKB");
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[chunks.length - 1]).toBe("data: [DONE]\n\n");
  });

  it("handles HTTP /v1/chat/completions requests against mock LLM server", async () => {
    llmServer.queueToolCall("get_executive_insight", { kd_wil: "20100" });

    const res = await fetch(`${llmBaseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-6-luna",
        messages: [{ role: "user", content: "Bagaimana performa Depok?" }],
      }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.choices[0].message.tool_calls[0].function.name).toBe("get_executive_insight");
  });
});
