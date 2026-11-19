/**
 * multi-turn-executive.test.ts
 * Tier 4: Real-World Application Scenarios
 *
 * Scenario 4:
 * Multi-turn dialogue session maintaining message history,
 * cumulative token ledger, session update, and IDR cost accumulation.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { TestMcpClient, TestChatApiService } from "../harness/testClients";
import { calculateFinOpsCost, USD_TO_IDR_RATE } from "@/lib/config/pricing";

describe("Tier 4 Scenario: Multi-Turn Executive Dialogue & Cumulative FinOps Audit", () => {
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

  it("maintains a 3-turn interactive dialogue with cumulative token aggregation and IDR cost tracking", async () => {
    // 1. Inisialisasi sesi percakapan multi-turn
    const session = await chatApi.createSession("gubernur-bapenda", "Rapat Koordinasi Fiskal Triwulan IV");
    expect(session.id).toBeDefined();

    let cumulativePrompt = 0;
    let cumulativeCompletion = 0;
    let cumulativeCostUsd = 0;

    // ==========================================
    // Turn 1: Evaluasi Pacing Hari Ini
    // ==========================================
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Bagaimana pacing pendapatan hari ini?",
    });

    const dto1 = await mcpClient.callTool<any>("get_executive_insight", { kd_wil: "all" });
    const p1 = 1100;
    const c1 = 250;
    const cost1 = calculateFinOpsCost(p1, c1, "gpt-6-luna");
    cumulativePrompt += p1;
    cumulativeCompletion += c1;
    cumulativeCostUsd += cost1.totalCostUsd;

    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Realisasi kumulatif Jabar saat ini adalah ${dto1.realisasi_kumulatif_formatted} (${dto1.persentase_capaian}%).`,
      model_name: "gpt-6-luna",
      tool_name: "get_executive_insight",
      prompt_tokens: p1,
      completion_tokens: c1,
      latency_ms: 750,
    });

    // ==========================================
    // Turn 2: Proyeksi Kas T+1
    // ==========================================
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Berapa proyeksi kas esok hari (T+1)?",
    });

    const dto2 = await mcpClient.callTool<any>("get_multi_horizon_forecast", { kd_wil: "all", horizon: "tomorrow" });
    const p2 = 1350;
    const c2 = 220;
    const cost2 = calculateFinOpsCost(p2, c2, "gpt-6-luna");
    cumulativePrompt += p2;
    cumulativeCompletion += c2;
    cumulativeCostUsd += cost2.totalCostUsd;

    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Proyeksi penerimaan kas PKB T+1 esok hari adalah ${dto2.projections.tomorrow.projected_revenue_formatted}.`,
      model_name: "gpt-6-luna",
      tool_name: "get_multi_horizon_forecast",
      prompt_tokens: p2,
      completion_tokens: c2,
      latency_ms: 810,
    });

    // ==========================================
    // Turn 3: Pertumbuhan YoY Kinerja
    // ==========================================
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Bagaimana pertumbuhan Year-over-Year volume KBM harian?",
    });

    const dto3 = await mcpClient.callTool<any>("get_kinerja_growth", { mode: "harian", date: "2026-11-18" });
    const p3 = 1500;
    const c3 = 280;
    const cost3 = calculateFinOpsCost(p3, c3, "gpt-6-luna");
    cumulativePrompt += p3;
    cumulativeCompletion += c3;
    cumulativeCostUsd += cost3.totalCostUsd;

    await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: `Pertumbuhan volume KBM mencapai +${dto3.growth_yoy.kbm_volume_pct}% dengan tren ${dto3.growth_yoy.volume_trend}.`,
      model_name: "gpt-6-luna",
      tool_name: "get_kinerja_growth",
      prompt_tokens: p3,
      completion_tokens: c3,
      latency_ms: 690,
    });

    // ==========================================
    // Verifikasi Keutuhan dan Akumulasi Sesi
    // ==========================================
    const sessions = await chatApi.getSessions("gubernur-bapenda");
    const active = sessions.find((s) => s.id === session.id);
    expect(active).toBeDefined();

    // 6 pesan (3 pertanyaan user + 3 balasan asisten)
    expect(active!.message_count).toBe(6);

    // Akumulasi token
    expect(active!.total_prompt_tokens).toBe(cumulativePrompt);
    expect(active!.total_completion_tokens).toBe(cumulativeCompletion);
    expect(active!.total_tokens).toBe(cumulativePrompt + cumulativeCompletion);

    // Akumulasi biaya USD & IDR
    expect(active!.estimated_cost_usd).toBeCloseTo(cumulativeCostUsd, 5);
    const expectedIdr = Math.round(cumulativeCostUsd * USD_TO_IDR_RATE);
    const actualIdr = Math.round(active!.estimated_cost_usd * USD_TO_IDR_RATE);
    expect(actualIdr).toBe(expectedIdr);
  });

  it("paginates multi-turn message history with limit and offset while preserving chronological ordering", async () => {
    const session = await chatApi.createSession("korwil-2", "Sesi Diskusi Pajak Daerah");

    // Simpan 4 pesan berurutan
    for (let i = 1; i <= 4; i++) {
      await chatApi.saveMessage(session.id, {
        role: i % 2 === 1 ? "user" : "assistant",
        content: `Pesan sekuensial #${i}`,
        prompt_tokens: 100 * i,
        completion_tokens: 50 * i,
      });
    }

    // Ambil halaman pertama: limit 2, offset 0
    const page1 = await chatApi.getMessages(session.id, 2, 0);
    expect(page1).toHaveLength(2);
    expect(page1[0].content).toBe("Pesan sekuensial #1");
    expect(page1[1].content).toBe("Pesan sekuensial #2");

    // Ambil halaman kedua: limit 2, offset 2
    const page2 = await chatApi.getMessages(session.id, 2, 2);
    expect(page2).toHaveLength(2);
    expect(page2[0].content).toBe("Pesan sekuensial #3");
    expect(page2[1].content).toBe("Pesan sekuensial #4");
  });
});
