/**
 * pairwise-mcp-finops.test.ts
 * Tier 3: Pairwise Combinations
 *
 * Test combination:
 * Execution of get_multi_horizon_forecast analytical tool paired with
 * FinOps ledger recording via saveMessage, validating prompt_tokens,
 * completion_tokens, latency_ms, and calculated USD/IDR costs.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { TestMcpClient, TestChatApiService } from "../harness/testClients";
import { calculateFinOpsCost, USD_TO_IDR_RATE } from "@/lib/config/pricing";

describe("Tier 3 Pairwise: MCP Multi-Horizon Forecast ↔ FinOps Ledger Audit", () => {
  let backend: MockBackendServer;
  let mcpClient: TestMcpClient;
  let chatApi: TestChatApiService;
  let serverUrl: string;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const { url } = await backend.start(0);
    serverUrl = url;
  });

  afterAll(async () => {
    if (mcpClient) mcpClient.disconnect();
    await backend.stop();
  });

  beforeEach(async () => {
    backend.resetState();
    if (mcpClient) mcpClient.disconnect();

    mcpClient = new TestMcpClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 5000,
    });
    await mcpClient.connect();

    chatApi = new TestChatApiService(serverUrl, "dev-mcp-key-12345");
  });

  it("executes get_multi_horizon_forecast (all horizons) and persists FinOps ledger with GPT-6 Luna pricing", async () => {
    // 1. Inisialisasi sesi percakapan
    const session = await chatApi.createSession("pimpinan-bapenda-01", "Evaluasi Proyeksi Multi-Horizon Jabar");
    expect(session.id).toBeDefined();
    expect(session.total_tokens).toBe(0);
    expect(session.estimated_cost_usd).toBe(0);

    // 2. Simpan prompt pertanyaan eksekutif
    const userQuery = "Berapa proyeksi kas PKB Jawa Barat untuk T+1, W+1, dan penutupan bulan berjalan?";
    const userMsg = await chatApi.saveMessage(session.id, {
      role: "user",
      content: userQuery,
    });
    expect(userMsg.id).toBeDefined();
    expect(userMsg.role).toBe("user");

    // 3. Eksekusi tool get_multi_horizon_forecast via MCP SSE JSON-RPC
    const toolOutput = await mcpClient.callTool<any>("get_multi_horizon_forecast", {
      kd_wil: "all",
      horizon: "all",
    });

    expect(toolOutput).toBeDefined();
    expect(toolOutput.kd_wil).toBe("all");
    expect(toolOutput.projections).toBeDefined();
    expect(toolOutput.projections.tomorrow.horizon).toBe("T+1");
    expect(toolOutput.projections.tomorrow.projected_revenue_rp).toBeGreaterThan(0);
    expect(toolOutput.projections.next_week.horizon).toBe("W+1");
    expect(toolOutput.projections.month_close.horizon).toBe("M");
    expect(toolOutput.intraday_pacing.velocity_assessment).toBe("STABLE");

    // 4. Simulasikan respons narasi LLM dengan konsumsi token
    const promptTokens = 1250;
    const completionTokens = 310;
    const latencyMs = 745;
    const modelName = "gpt-6-luna";

    const expectedCost = calculateFinOpsCost(promptTokens, completionTokens, modelName);

    // 5. Simpan pesan asisten beserta metadata audit FinOps ke backend REST
    const assistantMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Berdasarkan pemodelan multi-horizon, proyeksi kas PKB T+1 esok hari adalah ${toolOutput.projections.tomorrow.projected_revenue_formatted} dengan rasio kecepatan stabil.`,
      model_name: modelName,
      tool_name: "get_multi_horizon_forecast",
      tool_payload: toolOutput,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      latency_ms: latencyMs,
    });

    expect(assistantMsg.id).toBeDefined();
    expect(assistantMsg.role).toBe("assistant");
    expect(assistantMsg.total_tokens).toBe(promptTokens + completionTokens);
    expect(assistantMsg.estimated_cost_usd).toBeCloseTo(expectedCost.totalCostUsd, 5);
    expect(assistantMsg.latency_ms).toBe(latencyMs);

    // 6. Verifikasi akumulasi pada sesi
    const sessions = await chatApi.getSessions("pimpinan-bapenda-01");
    const updatedSession = sessions.find((s) => s.id === session.id);
    expect(updatedSession).toBeDefined();
    expect(updatedSession!.total_prompt_tokens).toBe(promptTokens);
    expect(updatedSession!.total_completion_tokens).toBe(completionTokens);
    expect(updatedSession!.total_tokens).toBe(promptTokens + completionTokens);
    expect(updatedSession!.estimated_cost_usd).toBeCloseTo(expectedCost.totalCostUsd, 5);
    expect(updatedSession!.message_count).toBe(2);

    // 7. Verifikasi konversi kurs IDR resmi (Rp 16.400 / USD)
    const costInIdr = Math.round(updatedSession!.estimated_cost_usd * USD_TO_IDR_RATE);
    expect(costInIdr).toBe(expectedCost.totalCostIdr);
  });

  it("executes get_multi_horizon_forecast for specific branch (Depok 20100) and audits Claude 3.7 Sonnet pricing", async () => {
    // 1. Inisialisasi sesi
    const session = await chatApi.createSession("bapenda-korwil-1", "Proyeksi Kas T+1 Samsat Depok");

    // 2. Eksekusi tool untuk cabang 20100
    const toolOutput = await mcpClient.callTool<any>("get_multi_horizon_forecast", {
      kd_wil: "20100",
      horizon: "tomorrow",
    });

    expect(toolOutput.kd_wil).toBe("20100");
    expect(toolOutput.projections.tomorrow.confidence_level_pct).toBeGreaterThan(90);

    // 3. Simpan pesan dengan model Claude 3.7 Sonnet ($3.00 / $15.00 per 1M)
    const promptTokens = 2400;
    const completionTokens = 450;
    const latencyMs = 1250;
    const modelName = "claude-3-7-sonnet";

    const expectedCost = calculateFinOpsCost(promptTokens, completionTokens, modelName);
    // (2400 / 1e6 * 3.0) + (450 / 1e6 * 15.0) = 0.0072 + 0.00675 = 0.01395 USD
    expect(expectedCost.totalCostUsd).toBe(0.01395);

    const savedMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Proyeksi penerimaan kas Samsat Kota Depok untuk T+1 tercatat sebesar ${toolOutput.projections.tomorrow.projected_revenue_formatted}.`,
      model_name: modelName,
      tool_name: "get_multi_horizon_forecast",
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      latency_ms: latencyMs,
    });

    expect(savedMsg.prompt_tokens).toBe(promptTokens);
    expect(savedMsg.completion_tokens).toBe(completionTokens);
    expect(savedMsg.total_tokens).toBe(2850);
    expect(savedMsg.model_name).toBe("claude-3-7-sonnet");

    // 4. Verifikasi riwayat pesan
    const history = await chatApi.getMessages(session.id);
    expect(history).toHaveLength(1);
    expect(history[0].tool_name).toBe("get_multi_horizon_forecast");
  });
});
