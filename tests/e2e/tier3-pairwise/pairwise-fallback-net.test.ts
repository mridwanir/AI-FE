/**
 * pairwise-fallback-net.test.ts
 * Tier 3: Pairwise Combinations
 *
 * Test combination:
 * Go backend downtime / network drop paired with client resilient
 * in-memory fallback adapter and error UI recovery.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { TestChatApiService } from "../harness/testClients";

describe("Tier 3 Pairwise: Backend Downtime & Network Drop ↔ Resilient In-Memory Fallback Adapter", () => {
  let backend: MockBackendServer;
  let chatApi: TestChatApiService;
  let serverUrl: string;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const { url } = await backend.start(0);
    serverUrl = url;
  });

  afterAll(async () => {
    await backend.stop();
  });

  beforeEach(() => {
    backend.resetState();
    chatApi = new TestChatApiService(serverUrl, "dev-mcp-key-12345");
  });

  it("activates in-memory fallback adapter when Go backend returns HTTP 500 downtime error", async () => {
    // 1. Simulasikan backend Go mengalami crash / 500 database pool error
    backend.simulateServerError(500, "PostgreSQL connection pool exhausted", 10);

    expect(chatApi.isFallbackActive()).toBe(false);

    // 2. Klien mencoba membuat sesi baru
    // Alih-alih melempar unhandled crash, resilient fallback adapter menangkap error dan mengembalikan fallback session
    const session = await chatApi.createSession("pimpinan-bapenda-01", "Evaluasi Cadangan");

    expect(session).toBeDefined();
    expect(session.id).toContain("fallback-sess");
    expect(chatApi.isFallbackActive()).toBe(true);

    // 3. Simpan pesan user dan asisten ke in-memory fallback
    const userMsg = await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Apakah sistem tetap dapat melayani pencatatan saat backend down?",
    });
    expect(userMsg.id).toBeDefined();
    expect(userMsg.role).toBe("user");

    const assistantMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: "Mode cadangan aktif: sistem merekam data sementara di memori klien.",
      model_name: "gpt-6-luna",
      prompt_tokens: 450,
      completion_tokens: 120,
      latency_ms: 50,
    });
    expect(assistantMsg.id).toBeDefined();
    expect(assistantMsg.total_tokens).toBe(570);
    expect(assistantMsg.estimated_cost_usd).toBeGreaterThan(0);

    // 4. Ambil pesan dari fallback adapter
    const messages = await chatApi.getMessages(session.id);
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe("user");
    expect(messages[1].role).toBe("assistant");

    // 5. Verifikasi statistik FinOps lokal fallback
    const stats = await chatApi.getFinOpsStats("all");
    expect(stats.total_sessions).toBe(1);
    expect(stats.total_messages).toBe(2);
    expect(stats.total_prompt_tokens).toBe(450);
    expect(stats.total_completion_tokens).toBe(120);
    expect(stats.total_cost_usd).toBeGreaterThan(0);
  });

  it("handles network socket drop and seamlessly maintains session state in memory", async () => {
    // 1. Buat sesi awal saat server sehat
    const session = await chatApi.createSession("user-wilayah", "Sesi Uji Jaringan");
    expect(session.id).toBeDefined();
    expect(chatApi.isFallbackActive()).toBe(false);

    // Simpan pesan pertama
    await chatApi.saveMessage(session.id, {
      role: "user",
      content: "Pesan sebelum jaringan terputus",
    });

    // 2. Simulasikan network socket drop / pemutusan koneksi mendadak
    backend.simulateNetworkFailure();

    // 3. Upaya simpan pesan asisten harus memicu fallback adapter secara transparan
    const fallbackMsg = await chatApi.saveMessage(session.id, {
      role: "assistant",
      content: "Tanggapan dicatat via fallback setelah socket terputus.",
      model_name: "gpt-6-luna",
      prompt_tokens: 800,
      completion_tokens: 150,
    });

    expect(fallbackMsg).toBeDefined();
    expect(fallbackMsg.content).toContain("fallback setelah socket terputus");
    expect(chatApi.isFallbackActive()).toBe(true);

    // 4. Periksa riwayat pesan fallback
    const fallbackMessages = await chatApi.getMessages(session.id);
    expect(fallbackMessages.length).toBeGreaterThanOrEqual(1);

    // 5. Pulihkan koneksi server dan verifikasi klien baru dapat tersambung kembali
    backend.clearSimulation();
    const recoveredChatApi = new TestChatApiService(serverUrl, "dev-mcp-key-12345");
    const newSession = await recoveredChatApi.createSession("user-wilayah", "Sesi Pasca Pemulihan");
    expect(newSession.id).toBeDefined();
    expect(recoveredChatApi.isFallbackActive()).toBe(false);
  });
});
