/**
 * uptd-samsat-eval-flow.test.ts
 * Tier 4: Real-World Application Scenarios
 *
 * Scenario 2:
 * Pimpinan Bapenda evaluating UPTD P3D Samsat Kota Depok (20100) ->
 * parameter validation -> get_spatial_ranking -> cluster evaluation ->
 * FinOps audit record.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import {
  TestMcpClient,
  TestChatApiService,
  sanitizeToolArguments,
} from "../harness/testClients";

describe("Tier 4 Scenario: UPTD Samsat Depok Performance Evaluation Flow", () => {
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

  it("evaluates Samsat Kota Depok (20100) against cluster K1 with ranking analysis and audit persistence", async () => {
    // 1. Pimpinan membuat sesi evaluasi UPTD
    const session = await chatApi.createSession("inspektorat-bapenda", "Evaluasi Kinerja UPTD Samsat Kota Depok");
    expect(session.id).toBeDefined();

    // 2. Pertanyaan Pimpinan
    const userQuery = "Bagaimana posisi peringkat kompetitif Samsat Kota Depok (20100) dan gap terhadap klaster K1?";
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: userQuery,
    });

    // 3. Validasi parameter: memastikan non-all kd_wil
    const rawArgs = { kd_wil: "20100", detail_level: "summary" };
    const cleanArgs = sanitizeToolArguments("get_spatial_ranking", rawArgs);
    expect(cleanArgs.kd_wil).toBe("20100");

    // 4. Eksekusi alat get_spatial_ranking
    const spatialDto = await mcpClient.callTool<any>("get_spatial_ranking", cleanArgs);
    expect(spatialDto.kd_wil).toBe("20100");
    expect(spatialDto.nama_wilayah).toBe("KOTA DEPOK");
    expect(spatialDto.klaster).toBe("K1");

    // Evaluasi gap klaster K1
    expect(spatialDto.cluster_comparison.branch_achievement_pct).toBe(78.44);
    expect(spatialDto.cluster_comparison.cluster_avg_achievement_pct).toBe(75.12);
    expect(spatialDto.cluster_comparison.gap_to_avg_pct).toBe(3.32);
    expect(spatialDto.cluster_comparison.relative_status).toBe("ABOVE_AVERAGE");

    // Evaluasi hierarki 3 level
    expect(spatialDto.rankings.provinsi.rank).toBe(4);
    expect(spatialDto.rankings.korwil.rank).toBe(1);
    expect(spatialDto.rankings.klaster.rank).toBe(2);

    // 5. Narasi rekomendasi evaluasi
    const narrative =
      `UPTD P3D Samsat Kota Depok menempati peringkat 4 se-Jawa Barat (dari 35 cabang), ` +
      `peringkat 1 di Korwil I (dari 6 cabang), dan peringkat 2 di Klaster K1 (dari 8 cabang). ` +
      `Capaian realisasi berada pada 78.44%, unggul +3.32% dari rata-rata klaster (75.12%). ` +
      `Status operasional dinilai ABOVE_AVERAGE tanpa indikasi anomali blind-spot.`;

    // 6. Rekam pesan asisten beserta FinOps token
    const promptTokens = 1220;
    const completionTokens = 260;
    const latencyMs = 820;

    const assistantMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: narrative,
      model_name: "gpt-6-luna",
      tool_name: "get_spatial_ranking",
      tool_payload: spatialDto,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      latency_ms: latencyMs,
    });

    expect(assistantMsg.id).toBeDefined();
    expect(assistantMsg.total_tokens).toBe(1480);

    // 7. Verifikasi riwayat sesi
    const history = await chatApi.getMessages(session.id);
    expect(history).toHaveLength(2);
    expect(history[1].tool_payload).toBeDefined();
  });

  it("executes multi-step comparative inquiry for Samsat Depok with follow-up quota check", async () => {
    const session = await chatApi.createSession("pimpinan-bapenda", "Evaluasi Menyeluruh Depok (Ranking & Kuota)");

    // Step 1: Peringkat Spasial
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Cek peringkat Samsat Depok 20100",
    });

    const rankingDto = await mcpClient.callTool<any>("get_spatial_ranking", { kd_wil: "20100" });
    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Depok berada di peringkat ${rankingDto.rankings.provinsi.rank} se-Jabar.`,
      model_name: "gpt-6-luna",
      tool_name: "get_spatial_ranking",
      prompt_tokens: 1100,
      completion_tokens: 150,
    });

    // Step 2: Kuota Harian Tindak Lanjut
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Berapa kuota harian minimal yang harus dipertahankan?",
    });

    const insightDto = await mcpClient.callTool<any>("get_executive_insight", { kd_wil: "20100" });
    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Samsat Depok wajib memenuhi kuota ${insightDto.kuota_unit_r4_per_hari} unit R4 dan ${insightDto.kuota_unit_r2_per_hari} unit R2 per hari.`,
      model_name: "gpt-6-luna",
      tool_name: "get_executive_insight",
      prompt_tokens: 1250,
      completion_tokens: 190,
    });

    // Verifikasi sesi terakumulasi secara konsisten
    const sessions = await chatApi.getSessions("pimpinan-bapenda");
    const active = sessions.find((s) => s.id === session.id);
    expect(active!.message_count).toBe(4);
    expect(active!.total_prompt_tokens).toBe(1100 + 1250);
    expect(active!.total_completion_tokens).toBe(150 + 190);
    expect(active!.total_tokens).toBe(2690);
  });
});
