/**
 * pairwise-parallel-tools.test.ts
 * Tier 3: Pairwise Combinations
 *
 * Test combination:
 * Simultaneous multi-tool execution (get_executive_insight + get_seasonal_forecast)
 * paired with unified token aggregation and response narration.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { TestMcpClient, TestChatApiService } from "../harness/testClients";
import { calculateFinOpsCost } from "@/lib/config/pricing";

describe("Tier 3 Pairwise: Simultaneous Multi-Tool Execution ↔ Unified Token Aggregation", () => {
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
      timeoutMs: 8000,
    });
    await mcpClient.connect();

    chatApi = new TestChatApiService(serverUrl, "dev-mcp-key-12345");
  });

  it("executes get_executive_insight and get_seasonal_forecast concurrently and aggregates tokens", async () => {
    const session = await chatApi.createSession("pimpinan-bapenda-01", "Evaluasi Komprehensif Pacing & Musiman");

    // Simpan pesan user
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Bagaimana capaian pacing saat ini dan berapa estimasi proyeksi akhir tahun menurut model musiman?",
    });

    // Eksekusi paralel dua tools MCP via kanal SSE JSON-RPC
    const [insightDto, seasonalDto] = await Promise.all([
      mcpClient.callTool<any>("get_executive_insight", { kd_wil: "all", detail_level: "summary" }),
      mcpClient.callTool<any>("get_seasonal_forecast", { kd_wil: "all" }),
    ]);

    // Verifikasi Tool 1 (get_executive_insight)
    expect(insightDto.kd_wil).toBe("all");
    expect(insightDto.data_source_tier).toBe("LIVE_CENTRAL");
    expect(insightDto.persentase_capaian).toBe(78.44);

    // Verifikasi Tool 2 (get_seasonal_forecast)
    expect(seasonalDto.kd_wil).toBe("all");
    expect(seasonalDto.model_name).toContain("Holt-Winters");
    expect(seasonalDto.scenarios.conservative.achievement_pct).toBeDefined();
    expect(seasonalDto.ktmdu_recovery.target_quota_units).toBe(42000);

    // Verifikasi call counts di server backend Go
    expect(backend.getCallCount("tool:get_executive_insight")).toBe(1);
    expect(backend.getCallCount("tool:get_seasonal_forecast")).toBe(1);

    // Agregasi token gabungan (Multi-Tool Call)
    // Panggilan pertama (pemilihan tools) + Panggilan kedua (sintesis narasi)
    const promptTokens = 1850;
    const completionTokens = 420;
    const totalTokens = promptTokens + completionTokens;
    const latencyMs = 1120;
    const modelName = "gpt-6-luna";

    const costCalc = calculateFinOpsCost(promptTokens, completionTokens, modelName);

    const narrative =
      `Pacing pendapatan PKB kumulatif saat ini mencapai ${insightDto.realisasi_kumulatif_formatted} (${insightDto.persentase_capaian}%). ` +
      `Berdasarkan dekomposisi musiman 5 tahunan (${seasonalDto.model_name}), skenario optimis memproyeksikan capaian ` +
      `${seasonalDto.scenarios.optimistic.projected_final_formatted} (${seasonalDto.scenarios.optimistic.achievement_pct}%), ` +
      `didukung kuota pencairan KTMDU sebanyak ${seasonalDto.ktmdu_recovery.target_quota_units.toLocaleString("id-ID")} unit.`;

    const assistantMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: narrative,
      model_name: modelName,
      tool_name: "get_executive_insight,get_seasonal_forecast",
      tool_payload: {
        executive_insight: insightDto,
        seasonal_forecast: seasonalDto,
      },
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      latency_ms: latencyMs,
    });

    expect(assistantMsg.id).toBeDefined();
    expect(assistantMsg.total_tokens).toBe(totalTokens);
    expect(assistantMsg.estimated_cost_usd).toBeCloseTo(costCalc.totalCostUsd, 5);

    // Verifikasi session aggregate
    const sessions = await chatApi.getSessions("pimpinan-bapenda-01");
    const currentSession = sessions.find((s) => s.id === session.id);
    expect(currentSession).toBeDefined();
    expect(currentSession!.total_tokens).toBe(totalTokens);
    expect(currentSession!.estimated_cost_usd).toBeCloseTo(costCalc.totalCostUsd, 5);
  });

  it("executes get_multi_horizon_forecast and get_spatial_ranking concurrently without ID collision", async () => {
    const session = await chatApi.createSession("korwil-1", "Analisis Ganda Samsat Depok 20100");

    // Eksekusi paralel dua tools cabang spesifik (Depok 20100)
    const [forecastDto, spatialDto] = await Promise.all([
      mcpClient.callTool<any>("get_multi_horizon_forecast", { kd_wil: "20100", horizon: "tomorrow" }),
      mcpClient.callTool<any>("get_spatial_ranking", { kd_wil: "20100" }),
    ]);

    expect(forecastDto.kd_wil).toBe("20100");
    expect(forecastDto.projections.tomorrow.horizon).toBe("T+1");

    expect(spatialDto.kd_wil).toBe("20100");
    expect(spatialDto.klaster).toBe("K1");
    expect(spatialDto.rankings.provinsi.rank).toBe(4);

    expect(backend.getCallCount("tool:get_multi_horizon_forecast")).toBe(1);
    expect(backend.getCallCount("tool:get_spatial_ranking")).toBe(1);

    // Simpan pesan asisten
    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Depok (peringkat 4 se-Jabar) diproyeksikan menerima kas T+1 sebesar ${forecastDto.projections.tomorrow.projected_revenue_formatted}.`,
      prompt_tokens: 1400,
      completion_tokens: 250,
      latency_ms: 910,
    });

    const messages = await chatApi.getMessages(session.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toContain("peringkat 4");
  });
});
