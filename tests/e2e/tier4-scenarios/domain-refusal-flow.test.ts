/**
 * domain-refusal-flow.test.ts
 * Tier 4: Real-World Application Scenarios
 *
 * Scenario 5:
 * User asks off-topic query (e.g. recipe/sports) -> DomainRefusalCard
 * rendered with suggested Samsat topic chips -> user clicks recommendation ->
 * recovery to analytical query.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import {
  MockLlmServer,
  createMockRefusalResponse,
  createMockOpenAICompletion,
} from "../harness/mockLlmServer";
import {
  TestMcpClient,
  TestChatApiService,
  createDomainRefusalData,
  evaluateDataSourceBadge,
} from "../harness/testClients";

describe("Tier 4 Scenario: Domain Refusal & Recommendation Recovery Flow", () => {
  let backend: MockBackendServer;
  let llmServer: MockLlmServer;
  let mcpClient: TestMcpClient;
  let chatApi: TestChatApiService;
  let serverUrl: string;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const bRes = await backend.start(0);
    serverUrl = bRes.url;

    llmServer = new MockLlmServer();
    await llmServer.start(0);
  });

  afterAll(async () => {
    if (mcpClient) mcpClient.disconnect();
    await llmServer.stop();
    await backend.stop();
  });

  beforeEach(async () => {
    backend.resetState();
    llmServer.clearQueue();
    llmServer.clearHistory();

    if (mcpClient) mcpClient.disconnect();
    mcpClient = new TestMcpClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 8000,
    });
    await mcpClient.connect();

    chatApi = new TestChatApiService(serverUrl, "dev-mcp-key-12345");
  });

  it("handles off-topic query with DomainRefusalCard and smoothly recovers when user selects suggested topic", async () => {
    const session = await chatApi.createSession("user-tamu", "Percakapan Penolakan & Pemulihan");
    expect(session.id).toBeDefined();

    // ==========================================
    // Fase 1: Pertanyaan di Luar Topik (Olahraga)
    // ==========================================
    const offTopicPrompt = "Siapa pemain sepak bola peraih Ballon d'Or terbanyak sepanjang sejarah?";
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: offTopicPrompt,
    });

    // LLM mengembalikan penolakan Layer 1
    const refusalResp = createMockRefusalResponse();
    llmServer.queueResponse(refusalResp);

    const res1 = await fetch(`${llmServer.getBaseUrl()}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-6-luna",
        messages: [{ role: "user", content: offTopicPrompt }],
      }),
    });
    const refusalJson = await res1.json();
    const refusalChoice = refusalJson.choices[0];

    // Assert: Tidak ada tool yang dipanggil
    expect(refusalChoice.message.tool_calls).toBeUndefined();
    expect(backend.getCallCount("tool:get_executive_insight")).toBe(0);

    // Simpan pesan penolakan asisten
    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: refusalChoice.message.content,
      model_name: "gpt-6-luna",
      prompt_tokens: refusalJson.usage.prompt_tokens,
      completion_tokens: refusalJson.usage.completion_tokens,
      latency_ms: 150,
    });

    // Kontrak UI: Memeriksa DomainRefusalCard
    const refusalCard = createDomainRefusalData();
    expect(refusalCard.title).toBe("Batasan Domain Mandat Kedinasan");
    expect(refusalCard.suggestedTopics).toHaveLength(4);

    // ==========================================
    // Fase 2: User Mengklik Rekomendasi Topik
    // ==========================================
    // User memilih topik ke-1 dari suggested chips
    const selectedRecommendation = refusalCard.suggestedTopics[0]; // "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?"
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: selectedRecommendation,
    });

    // Sekarang sistem bertransisi ke query analitik yang valid
    const insightDto = await mcpClient.callTool<any>("get_executive_insight", {
      kd_wil: "all",
      detail_level: "summary",
    });

    expect(insightDto.kd_wil).toBe("all");
    expect(insightDto.data_source_tier).toBe("LIVE_CENTRAL");
    expect(backend.getCallCount("tool:get_executive_insight")).toBe(1);

    // LLM menghasilkan narasi eksekutif analitik
    const analyticalNarrative =
      `Realisasi kumulatif PKB Jawa Barat saat ini mencapai ${insightDto.realisasi_kumulatif_formatted} (${insightDto.persentase_capaian}%). ` +
      `Status resmi: ${insightDto.label_status_resmi}.`;

    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: analyticalNarrative,
      model_name: "gpt-6-luna",
      tool_name: "get_executive_insight",
      tool_payload: insightDto,
      prompt_tokens: 1150,
      completion_tokens: 280,
      latency_ms: 820,
    });

    // ==========================================
    // Verifikasi Transisi Sesi Lengkap
    // ==========================================
    const history = await chatApi.getMessages(session.id);
    expect(history).toHaveLength(4);

    // Turn 1: Refusal (0 tools)
    expect(history[0].content).toContain("Ballon d'Or");
    expect(history[1].tool_name).toBeUndefined();
    expect(history[1].total_tokens).toBeLessThan(200);

    // Turn 2: Recovered Analytical Query (Tool executed)
    expect(history[2].content).toContain("evaluasi pacing PKB");
    expect(history[3].tool_name).toBe("get_executive_insight");
    expect(history[3].content).toContain("Realisasi kumulatif PKB");

    // Lencana live aktif pada Turn 2
    const badge = evaluateDataSourceBadge(String(history[3].tool_payload?.data_source_tier || "LIVE_CENTRAL"));
    expect(badge.isLive).toBe(true);
  });

  it("refuses general entertainment queries while displaying educational mandate message", async () => {
    const session = await chatApi.createSession("user-tamu", "Uji Hiburan Film");

    const entertainmentQuery = "Rekomendasikan 5 film bioskop terbaru yang sedang viral minggu ini";
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: entertainmentQuery,
    });

    const refusal = createMockRefusalResponse(
      "Mohon maaf, tugas saya terbatas secara eksklusif pada analisis Pajak Kendaraan Bermotor (PKB) Jawa Barat."
    );
    llmServer.queueResponse(refusal);

    const res = await fetch(`${llmServer.getBaseUrl()}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-6-luna",
        messages: [{ role: "user", content: entertainmentQuery }],
      }),
    });
    const json = await res.json();
    const content = json.choices[0].message.content;

    expect(content).toContain("Pajak Kendaraan Bermotor (PKB)");
    expect(backend.getCallCount("tool:get_executive_insight")).toBe(0);

    const card = createDomainRefusalData();
    expect(card.warningText).toContain("tidak dapat dilayani demi menjaga efisiensi operasional dan marwah kedinasan");
  });
});
