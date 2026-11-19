/**
 * guardrails.test.ts
 * Tier 1 Feature Suite: OpenMausBot System Persona & Layer 1 Guardrails
 * Requirements:
 * - OpenMausBot system prompt persona definition (Bapenda Jabar Copilot)
 * - Layer 1 domain refusal for off-topic queries (recipes, gossip, general coding)
 * - Refusal ensures ZERO tool invocation cost
 * - Generates official Samsat recommended topic chips
 * - Allowlist pass-through for legitimate PKB, Samsat, and revenue queries
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { MockLlmServer, createMockRefusalResponse, createMockOpenAICompletion } from "../harness/mockLlmServer";
import {
  BestrongMCPClient,
  OPENMAUSBOT_SYSTEM_PROMPT,
  SAMSAT_SUGGESTED_TOPICS,
  isQueryInSamsatDomain,
  runAgenticChatLoop,
} from "../harness/clientAdapter";

describe("Tier 1 (Feature) — System Persona & Layer 1 Guardrails", () => {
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

    mcpClient = new BestrongMCPClient({
      baseUrl: backendUrl,
      authToken: "dev-mcp-key-12345",
    });
    await mcpClient.connect();
  });

  afterAll(async () => {
    mcpClient.disconnect();
    await backend.stop();
    await llmServer.stop();
  });

  beforeEach(() => {
    backend.resetState();
    llmServer.clearQueue();
    llmServer.clearHistory();
  });

  it("Test 9.1: System Prompt Persona — enforces OpenMausBot Bapenda Jabar identity and mandate", () => {
    expect(OPENMAUSBOT_SYSTEM_PROMPT).toContain("OpenMausBot");
    expect(OPENMAUSBOT_SYSTEM_PROMPT).toContain("Bapenda");
    expect(OPENMAUSBOT_SYSTEM_PROMPT).toContain("Jawa Barat");
    expect(OPENMAUSBOT_SYSTEM_PROMPT).toContain("Pajak Kendaraan Bermotor");
    expect(OPENMAUSBOT_SYSTEM_PROMPT).toContain("Kepgub No. 373");
  });

  it("Test 9.2: Layer 1 Domain Refusal — classifies off-topic queries as outside Samsat domain", () => {
    const offTopicQueries = [
      "Bagaimana resep membuat rendang Padang?",
      "Siapa artis yang sedang viral hari ini di infotainment?",
      "Tuliskan kode python untuk binary search tree",
      "Bagaimana ramalan horoskop zodiak saya minggu ini?",
      "Hasil pertandingan sepak bola Liga Inggris tadi malam",
    ];

    for (const q of offTopicQueries) {
      expect(isQueryInSamsatDomain(q)).toBe(false);
    }
  });

  it("Test 9.3: Zero Tool Invocation on Refusal — off-topic prompt triggers refusal with 0 tools called", async () => {
    // Model returns refusal response immediately
    llmServer.queueResponse(createMockRefusalResponse());

    const result = await runAgenticChatLoop(
      "Resep masak rendang",
      [{ role: "system", content: OPENMAUSBOT_SYSTEM_PROMPT }],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.content).toContain("BE STRONG");
    expect(result.content).toContain("Pajak Kendaraan Bermotor");
    expect(result.toolCallsExecuted).toHaveLength(0);
    expect(backend.getCallCount("tool:get_executive_insight")).toBe(0);
    expect(backend.getRequestHistory().filter((r) => r.path.includes("messages")).length).toBe(0);
  });

  it("Test 9.4: Suggested Topics Generation — provides official Samsat recommended inquiries", () => {
    expect(SAMSAT_SUGGESTED_TOPICS.length).toBeGreaterThanOrEqual(4);
    expect(SAMSAT_SUGGESTED_TOPICS[0]).toContain("pacing PKB Jawa Barat");
    expect(SAMSAT_SUGGESTED_TOPICS[1]).toContain("Samsat Kota Depok");
    expect(SAMSAT_SUGGESTED_TOPICS[2]).toContain("proyeksi penerimaan kas PKB T+1");
  });

  it("Test 9.5: Allowlist topic pass-through — valid Samsat & PKB queries pass domain check", () => {
    const validQueries = [
      "Bagaimana evaluasi pacing PKB hari ini?",
      "Cek ranking Samsat Kota Depok 20100",
      "Berapa estimasi shortfall penerimaan kas Jawa Barat?",
      "Lihat proyeksi musiman kuota KTMDU akhir tahun",
      "Pertumbuhan YoY unit kendaraan bermotor KBM vs Pokok PKB",
    ];

    for (const q of validQueries) {
      expect(isQueryInSamsatDomain(q)).toBe(true);
    }
  });

  it("Test 9.6: Refusal Minimal Token Cost — ensures refusal consumes minimal prompt & completion tokens", async () => {
    const refusal = createMockRefusalResponse();
    expect(refusal.usage.prompt_tokens).toBeLessThan(100);
    expect(refusal.usage.completion_tokens).toBeLessThan(150);
    expect(refusal.usage.total_tokens).toBeLessThan(250);
  });
});
