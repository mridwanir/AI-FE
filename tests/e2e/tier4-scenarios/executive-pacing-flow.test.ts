/**
 * executive-pacing-flow.test.ts
 * Tier 4: Real-World Application Scenarios
 *
 * Scenario 1:
 * Complete daily executive pacing workflow ("Bagaimana pacing pendapatan hari ini?")
 * exercising session creation -> get_executive_insight -> LIVE_CENTRAL badge ->
 * FinOps tracking -> BalonChat rendering.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import {
  TestMcpClient,
  TestChatApiService,
  evaluateDataSourceBadge,
  formatBalonChatView,
} from "../harness/testClients";
import { calculateFinOpsCost } from "@/lib/config/pricing";

describe("Tier 4 Scenario: Daily Executive Pacing Flow", () => {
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

  it("completes full executive pacing inquiry with LIVE_CENTRAL badge, FinOps logging, and BalonChat view", async () => {
    // 1. Pimpinan Bapenda membuka sesi baru di web dashboard
    const session = await chatApi.createSession("pimpinan-bapenda-utama", "Pacing Pendapatan Jabar Hari Ini");
    expect(session.id).toBeDefined();

    // 2. User mengirimkan prompt pertanyaan
    const userQuery = "Bagaimana pacing pendapatan hari ini?";
    const userMsg = await chatApi.saveMessage(session.id, {
      role: "user",
      content: userQuery,
    });
    expect(userMsg.role).toBe("user");

    // 3. Agent memanggil analytical tool get_executive_insight
    const insightDto = await mcpClient.callTool<any>("get_executive_insight", {
      kd_wil: "all",
      detail_level: "summary",
    });

    expect(insightDto).toBeDefined();
    expect(insightDto.kd_wil).toBe("all");
    expect(insightDto.nama_wilayah).toBe("PROVINSI JAWA BARAT");
    expect(insightDto.data_source_tier).toBe("LIVE_CENTRAL");
    expect(insightDto.target_tahunan_formatted).toBe("Rp 9,85 Triliun");
    expect(insightDto.realisasi_kumulatif_formatted).toBe("Rp 7,73 Triliun");
    expect(insightDto.persentase_capaian).toBe(78.44);
    expect(insightDto.label_status_resmi).toContain("Kategori Waspada");

    // 4. LLM menyusun narasi strategis berdasarkan DTO deterministik
    const promptTokens = 1180;
    const completionTokens = 295;
    const latencyMs = 790;
    const modelName = "gpt-6-luna";

    const narrative =
      `Realisasi kumulatif PKB Provinsi Jawa Barat hari ini tercatat sebesar ${insightDto.realisasi_kumulatif_formatted} ` +
      `dari target ${insightDto.target_tahunan_formatted} (${insightDto.persentase_capaian}%). ` +
      `Status resmi berdasarkan Kepgub No. 373: ${insightDto.label_status_resmi}. ` +
      `Untuk mencapai target akhir tahun dalam 35 sisa hari kerja, diperlukan akselerasi kuota harian ` +
      `${insightDto.kuota_unit_r4_per_hari.toLocaleString("id-ID")} unit R4 dan ${insightDto.kuota_unit_r2_per_hari.toLocaleString("id-ID")} unit R2.`;

    // 5. Catat pesan asisten ke FinOps ledger
    const assistantMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: narrative,
      model_name: modelName,
      tool_name: "get_executive_insight",
      tool_payload: insightDto,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      latency_ms: latencyMs,
    });

    expect(assistantMsg.id).toBeDefined();
    expect(assistantMsg.total_tokens).toBe(promptTokens + completionTokens);

    // 6. Validasi kontrak tampilan DataSourceBadge
    const badge = evaluateDataSourceBadge(insightDto.data_source_tier);
    expect(badge.tier).toBe("LIVE_CENTRAL");
    expect(badge.isLive).toBe(true);
    expect(badge.label).toBe("Live Samsat Terpusat");
    expect(badge.pulseClass).toContain("animate-pulse");

    // 7. Validasi pemodelan BalonChat UI
    const balonChatView = formatBalonChatView(assistantMsg, insightDto.data_source_tier);
    expect(balonChatView.isAssistant).toBe(true);
    expect(balonChatView.badge?.isLive).toBe(true);
    expect(balonChatView.badge?.label).toBe("Live Samsat Terpusat");
    expect(balonChatView.finopsCostFormatted).toBeDefined();
    expect(balonChatView.finopsCostFormatted).toContain("Rp");

    // 8. Verifikasi audit FinOps pada sesi
    const sessions = await chatApi.getSessions("pimpinan-bapenda-utama");
    const active = sessions.find((s) => s.id === session.id);
    expect(active!.message_count).toBe(2);
    expect(active!.total_tokens).toBe(promptTokens + completionTokens);
  });

  it("completes pacing inquiry for Samsat Kota Depok (20100) with branch quota targets", async () => {
    const session = await chatApi.createSession("korwil-1", "Pacing Samsat Kota Depok");

    // Query spesifik cabang Depok (20100)
    const dto = await mcpClient.callTool<any>("get_executive_insight", {
      kd_wil: "20100",
      detail_level: "summary",
    });

    expect(dto.kd_wil).toBe("20100");
    expect(dto.nama_wilayah).toBe("KOTA DEPOK");
    expect(dto.klaster).toBe("K1");
    expect(dto.target_tahunan_formatted).toBe("Rp 485,00 Miliar");
    expect(dto.realisasi_kumulatif_formatted).toBe("Rp 380,45 Miliar");
    expect(dto.potensi_shortfall_formatted).toBe("Rp 39,80 Miliar");
    expect(dto.kuota_unit_r4_per_hari).toBe(312);
    expect(dto.kuota_unit_r2_per_hari).toBe(1450);

    const saved = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Target harian minimal Samsat Kota Depok adalah ${dto.target_harian_minimal_formatted} dengan kuota 312 unit R4/hari.`,
      model_name: "gpt-6-luna",
      tool_name: "get_executive_insight",
      prompt_tokens: 950,
      completion_tokens: 180,
    });

    expect(saved.prompt_tokens).toBe(950);
    expect(saved.completion_tokens).toBe(180);
    expect(saved.total_tokens).toBe(1130);
  });
});
