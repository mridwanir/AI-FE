/**
 * agentic-loop.test.ts
 * Tier 1 Feature Suite: Agentic Tool Calling Loop
 * Requirements:
 * - Direct answer without tools (0 tools invoked)
 * - Single tool execution (LLM requests tool -> MCP executes -> LLM narrates)
 * - Parallel multi-tool execution (LLM requests multiple tools concurrently)
 * - Tool execution error recovery (handles tool error gracefully in loop)
 * - Token usage accumulation across multiple loop iterations
 * - Safety ceiling (MAX_ITERATIONS = 5)
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { MockLlmServer, createMockOpenAICompletion } from "../harness/mockLlmServer";
import {
  BestrongMCPClient,
  runAgenticChatLoop,
} from "../harness/clientAdapter";

describe("Tier 1 (Feature) — Agentic Tool Calling Loop", () => {
  let backend: MockBackendServer;
  let llmServer: MockLlmServer;
  let backendUrl: string;
  let llmUrl: string;
  let mcpClient: BestrongMCPClient;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const bRes = await backend.start(0);
    backendUrl = bRes.url;

    llmServer = new MockLlmServer();
    const lRes = await llmServer.start(0);
    llmUrl = lRes.url;
  });

  afterAll(async () => {
    await backend.stop();
    await llmServer.stop();
  });

  beforeEach(async () => {
    backend.resetState();
    llmServer.clearQueue();
    llmServer.clearHistory();

    mcpClient = new BestrongMCPClient({
      baseUrl: backendUrl,
      authToken: "dev-mcp-key-12345",
    });
    await mcpClient.connect();
  });

  afterEach(() => {
    if (mcpClient) {
      mcpClient.disconnect();
    }
  });

  it("Test 8.1: Direct answer — returns immediately when LLM provides narrative without tool_calls", async () => {
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: "Salam Bapenda. Pajak Kendaraan Bermotor (PKB) dikelola oleh Bapenda Jawa Barat.",
        toolCalls: [],
        promptTokens: 150,
        completionTokens: 25,
      })
    );

    const result = await runAgenticChatLoop(
      "Apa itu Bapenda Jabar?",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.content).toContain("Bapenda Jawa Barat");
    expect(result.toolCallsExecuted).toHaveLength(0);
    expect(result.promptTokens).toBe(150);
    expect(result.completionTokens).toBe(25);
    expect(result.totalTokens).toBe(175);
  });

  it("Test 8.2: Single tool execution — executes tool via MCP and returns synthesized narrative", async () => {
    // 1st LLM call: demands tool call
    llmServer.queueResponse(
      createMockOpenAICompletion({
        toolCalls: [
          {
            name: "get_executive_insight",
            arguments: { kd_wil: "20100", detail_level: "summary" },
          },
        ],
        promptTokens: 800,
        completionTokens: 50,
      })
    );

    // 2nd LLM call: final synthesized narrative
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: "Capaian PKB Kota Depok per hari ini mencapai 78.44%, berada dalam Kategori Waspada.",
        toolCalls: [],
        promptTokens: 1200,
        completionTokens: 150,
      })
    );

    const result = await runAgenticChatLoop(
      "Bagaimana capaian Depok hari ini?",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.toolCallsExecuted).toHaveLength(1);
    expect(result.toolCallsExecuted[0].toolName).toBe("get_executive_insight");
    expect(result.toolCallsExecuted[0].args.kd_wil).toBe("20100");
    expect(result.content).toContain("Kota Depok");
    expect(result.content).toContain("78.44%");

    // Verify token aggregation across 2 turns
    expect(result.promptTokens).toBe(2000); // 800 + 1200
    expect(result.completionTokens).toBe(200); // 50 + 150
    expect(result.totalTokens).toBe(2200);
  });

  it("Test 8.3: Parallel multi-tool execution — executes multiple tools within single LLM response", async () => {
    // 1st LLM call: requests 2 tools in parallel
    llmServer.queueResponse(
      createMockOpenAICompletion({
        toolCalls: [
          { name: "get_seasonal_forecast", arguments: { kd_wil: "all" } },
          { name: "get_multi_horizon_forecast", arguments: { kd_wil: "all", horizon: "all" } },
        ],
        promptTokens: 900,
        completionTokens: 80,
      })
    );

    // 2nd LLM call: synthesized response
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: "Berdasarkan dekomposisi musiman 5 tahunan dan proyeksi multi-horizon...",
        toolCalls: [],
        promptTokens: 1600,
        completionTokens: 250,
      })
    );

    const result = await runAgenticChatLoop(
      "Berikan proyeksi musiman dan multi-horizon Jawa Barat",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.toolCallsExecuted).toHaveLength(2);
    const names = result.toolCallsExecuted.map((t) => t.toolName);
    expect(names).toContain("get_seasonal_forecast");
    expect(names).toContain("get_multi_horizon_forecast");
    expect(result.content).toContain("dekomposisi musiman");
  });

  it("Test 8.4: Tool error recovery — provides error response to LLM and recovers gracefully", async () => {
    // 1st LLM call: requests spatial ranking with invalid 'all' kd_wil
    llmServer.queueResponse(
      createMockOpenAICompletion({
        toolCalls: [
          { name: "get_spatial_ranking", arguments: { kd_wil: "all" } },
        ],
        promptTokens: 600,
        completionTokens: 40,
      })
    );

    // 2nd LLM call: LLM recognizes error and returns polite guidance
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: "Mohon maaf, pemeringkatan spasial memerlukan kode cabang spesifik (misal: '20100' untuk Depok).",
        toolCalls: [],
        promptTokens: 850,
        completionTokens: 60,
      })
    );

    const result = await runAgenticChatLoop(
      "Ranking seluruh samsat",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.content).toContain("kode cabang spesifik");

    // History in LLM server must have received tool message containing error: true
    const history = llmServer.getRequestHistory();
    const secondReqBody = history[1].body;
    const toolMsg = secondReqBody.messages.find((m: any) => m.role === "tool");
    expect(toolMsg).toBeDefined();
    expect(toolMsg.content).toContain("error");
  });

  it("Test 8.5: LLM request parameters — uses temperature 0.1 for deterministic fiscal reporting", async () => {
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: "Halo Pimpinan",
        toolCalls: [],
      })
    );

    await runAgenticChatLoop(
      "Tes suhu",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    const history = llmServer.getRequestHistory();
    expect(history).toHaveLength(1);
    expect(history[0].body.temperature).toBe(0.1);
  });
});
