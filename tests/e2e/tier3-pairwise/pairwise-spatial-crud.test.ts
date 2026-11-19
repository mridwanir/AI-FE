/**
 * pairwise-spatial-crud.test.ts
 * Tier 3: Pairwise Combinations
 *
 * Test combination:
 * Spatial ranking tool (get_spatial_ranking for kd_wil 20100) paired with
 * session history persistence and cluster K1 gap evaluation.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { TestMcpClient, TestChatApiService } from "../harness/testClients";

describe("Tier 3 Pairwise: Spatial Ranking Tool ↔ Session CRUD & Cluster K1 Evaluation", () => {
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

  it("evaluates UPTD Samsat Depok (20100) against cluster K1 and persists in session history", async () => {
    // 1. Buat sesi chat khusus evaluasi cabang
    const session = await chatApi.createSession("evaluator-wilayah", "Evaluasi Klaster K1 Samsat Kota Depok");
    expect(session.id).toBeDefined();

    // 2. Simpan pertanyaan user
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Bagaimana posisi peringkat Samsat Kota Depok (20100) dibanding rata-rata Klaster K1?",
    });

    // 3. Panggil MCP get_spatial_ranking untuk kd_wil 20100
    const spatialDto = await mcpClient.callTool<any>("get_spatial_ranking", {
      kd_wil: "20100",
      detail_level: "summary",
    });

    expect(spatialDto).toBeDefined();
    expect(spatialDto.kd_wil).toBe("20100");
    expect(spatialDto.nama_wilayah).toBe("KOTA DEPOK");
    expect(spatialDto.klaster).toBe("K1");

    // Evaluasi gap klaster K1
    const cluster = spatialDto.cluster_comparison;
    expect(cluster).toBeDefined();
    expect(cluster.cluster_avg_achievement_pct).toBe(75.12);
    expect(cluster.branch_achievement_pct).toBe(78.44);
    expect(cluster.gap_to_avg_pct).toBe(3.32);
    expect(cluster.relative_status).toBe("ABOVE_AVERAGE");

    // 4. Simpan narasi asisten ke riwayat sesi
    const narrative = `Samsat Kota Depok mencatatkan capaian realisasi 78.44%, unggul +3.32% di atas rata-rata Klaster K1 (75.12%) dengan status ABOVE_AVERAGE.`;
    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: narrative,
      model_name: "gpt-6-luna",
      tool_name: "get_spatial_ranking",
      tool_payload: spatialDto,
      prompt_tokens: 1100,
      completion_tokens: 220,
      latency_ms: 680,
    });

    // 5. Ambil riwayat percakapan dan validasi kelengkapan
    const messages = await chatApi.getMessages(session.id);
    expect(messages).toHaveLength(2);

    expect(messages[0].role).toBe("user");
    expect(messages[0].content).toContain("20100");

    expect(messages[1].role).toBe("assistant");
    expect(messages[1].tool_name).toBe("get_spatial_ranking");
    expect(messages[1].content).toContain("Klaster K1");
    expect(messages[1].content).toContain("ABOVE_AVERAGE");
  });

  it("validates 3-tier hierarchy rankings and ensures 'all' rejection preserves session integrity", async () => {
    const session = await chatApi.createSession("evaluator-wilayah", "Cek Hierarki Spasial & Guardrail");

    // 1. Panggilan valid: 3 level hierarki
    const spatialDto = await mcpClient.callTool<any>("get_spatial_ranking", {
      kd_wil: "20100",
    });

    const r = spatialDto.rankings;
    expect(r.provinsi.rank).toBe(4);
    expect(r.provinsi.total).toBe(35);
    expect(r.korwil.rank).toBe(1);
    expect(r.korwil.total).toBe(6);
    expect(r.klaster.rank).toBe(2);
    expect(r.klaster.total).toBe(8);

    // 2. Upaya memanggil 'all' harus gagal dan memunculkan error validasi
    let thrownError: any = null;
    try {
      await mcpClient.callTool<any>("get_spatial_ranking", {
        kd_wil: "all",
      });
    } catch (e: any) {
      thrownError = e;
    }

    expect(thrownError).toBeDefined();
    expect(thrownError.message).toContain("tidak boleh 'all'");

    // 3. Verifikasi bahwa error tidak merusak sesi yang ada
    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Peringkat Samsat Depok: Peringkat 4 di Provinsi (dari 35), Peringkat 1 di Korwil (dari 6), dan Peringkat 2 di Klaster K1 (dari 8).`,
      prompt_tokens: 850,
      completion_tokens: 180,
    });

    const messages = await chatApi.getMessages(session.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toContain("Peringkat 4 di Provinsi");
  });
});
