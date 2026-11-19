/**
 * year-end-forecast-flow.test.ts
 * Tier 4: Real-World Application Scenarios
 *
 * Scenario 3:
 * Year-end revenue projection & KTMDU recovery flow ->
 * get_seasonal_forecast + get_multi_horizon_forecast ->
 * shortfall analysis and daily R4/R2 quota check.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { TestMcpClient, TestChatApiService } from "../harness/testClients";
import { calculateFinOpsCost } from "@/lib/config/pricing";

describe("Tier 4 Scenario: Year-End Revenue Projection & KTMDU Recovery Flow", () => {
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

  it("completes provincial year-end revenue projection and KTMDU recovery target workflow", async () => {
    // 1. Buat sesi proyeksi tahunan
    const session = await chatApi.createSession("tim-anggaran-bapenda", "Proyeksi Akhir Tahun & KTMDU Jawa Barat");
    expect(session.id).toBeDefined();

    // 2. Pertanyaan pimpinan tentang outlook akhir tahun
    const userPrompt =
      "Berapa estimasi capaian penerimaan PKB Jawa Barat hingga akhir tahun dan berapa target pencairan tunggakan KTMDU?";
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: userPrompt,
    });

    // 3. Panggil kombinasi 2 tools analitik
    const [seasonalDto, horizonDto] = await Promise.all([
      mcpClient.callTool<any>("get_seasonal_forecast", { kd_wil: "all" }),
      mcpClient.callTool<any>("get_multi_horizon_forecast", { kd_wil: "all", horizon: "month_close" }),
    ]);

    // Verifikasi output dekomposisi musiman 5 tahunan
    expect(seasonalDto.model_name).toContain("Holt-Winters");
    expect(seasonalDto.scenarios.conservative.achievement_pct).toBe(91.79);
    expect(seasonalDto.scenarios.optimistic.achievement_pct).toBe(100.93);
    expect(seasonalDto.ktmdu_recovery.target_quota_units).toBe(42000);
    expect(seasonalDto.ktmdu_recovery.potential_revenue_formatted).toBe("Rp 18,90 Miliar");

    // Verifikasi output proyeksi penutupan bulan berjalan
    expect(horizonDto.projections.month_close.horizon).toBe("M");
    expect(horizonDto.projections.month_close.projected_gap_formatted).toBe("-Rp 7,00 Miliar");

    // 4. Sintesis narasi eksekutif
    const promptTokens = 1920;
    const completionTokens = 380;
    const latencyMs = 1150;
    const modelName = "gpt-6-luna";

    const narrative =
      `Proyeksi akhir tahun Provinsi Jawa Barat berdasarkan model Holt-Winters 5 tahunan berada pada rentang: ` +
      `Skenario Konservatif ${seasonalDto.scenarios.conservative.projected_final_formatted} (${seasonalDto.scenarios.conservative.achievement_pct}%), ` +
      `dan Skenario Optimis ${seasonalDto.scenarios.optimistic.projected_final_formatted} (${seasonalDto.scenarios.optimistic.achievement_pct}%). ` +
      `Untuk menutup potensi gap bulanan (${horizonDto.projections.month_close.projected_gap_formatted}), ` +
      `disiapkan kuota pencairan KTMDU sebesar ${seasonalDto.ktmdu_recovery.target_quota_units.toLocaleString("id-ID")} unit ` +
      `dengan potensi penerimaan ${seasonalDto.ktmdu_recovery.potential_revenue_formatted}.`;

    // 5. Catat audit FinOps
    const costCalc = calculateFinOpsCost(promptTokens, completionTokens, modelName);
    const assistantMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: narrative,
      model_name: modelName,
      tool_name: "get_seasonal_forecast,get_multi_horizon_forecast",
      tool_payload: { seasonal: seasonalDto, horizon: horizonDto },
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      latency_ms: latencyMs,
    });

    expect(assistantMsg.id).toBeDefined();
    expect(assistantMsg.total_tokens).toBe(2300);
    expect(assistantMsg.estimated_cost_usd).toBeCloseTo(costCalc.totalCostUsd, 5);

    // 6. Verifikasi sesi
    const history = await chatApi.getMessages(session.id);
    expect(history).toHaveLength(2);
    expect(history[1].content).toContain("42.000 unit");
  });

  it("forecasts year-end shortfall and daily R4/R2 quota check for Samsat Kota Depok (20100)", async () => {
    const session = await chatApi.createSession("korwil-1", "Proyeksi Shortfall Samsat Depok 20100");

    // Panggil get_seasonal_forecast dan get_executive_insight untuk Depok
    const [seasonalDto, insightDto] = await Promise.all([
      mcpClient.callTool<any>("get_seasonal_forecast", { kd_wil: "20100" }),
      mcpClient.callTool<any>("get_executive_insight", { kd_wil: "20100" }),
    ]);

    expect(seasonalDto.kd_wil).toBe("20100");
    expect(insightDto.kd_wil).toBe("20100");

    // Validasi shortfall dan kuota
    expect(insightDto.potensi_shortfall_formatted).toBe("Rp 39,80 Miliar");
    expect(insightDto.target_harian_minimal_formatted).toBe("Rp 2,99 Miliar");
    expect(insightDto.kuota_unit_r4_per_hari).toBe(312);
    expect(insightDto.kuota_unit_r2_per_hari).toBe(1450);
    expect(insightDto.sisa_hari_kerja).toBe(35);

    const saved = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Samsat Depok menghadapi potensi shortfall ${insightDto.potensi_shortfall_formatted}. Dalam 35 sisa hari kerja, target harian adalah ${insightDto.target_harian_minimal_formatted} (312 unit R4 dan 1.450 unit R2 per hari).`,
      model_name: "gpt-6-luna",
      tool_name: "get_seasonal_forecast,get_executive_insight",
      prompt_tokens: 1800,
      completion_tokens: 280,
    });

    expect(saved.total_tokens).toBe(2080);
    expect(saved.estimated_cost_usd).toBeGreaterThan(0);
  });
});
