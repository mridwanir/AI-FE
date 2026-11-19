/**
 * rest-crud.test.ts
 * Tier 1 Feature Suite: REST CRUD Chat & FinOps Ledger Service
 * Requirements:
 * - createSession: POST /api/v1/chat/sessions
 * - getSessions: GET /api/v1/chat/sessions with user_id filter
 * - saveMessage: POST /api/v1/chat/sessions/:id/messages (user and assistant with tokens)
 * - getMessages: GET /api/v1/chat/sessions/:id/messages with pagination
 * - finopsStats: GET /api/v1/chat/finops/stats
 * - Standard Go Fiber envelope { success: true, data: ... } unwrapping
 * - HTTP error handling (400, 404)
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { ChatAPIService } from "../harness/clientAdapter";

describe("Tier 1 (Feature) — REST CRUD Chat & FinOps Ledger Service", () => {
  let backend: MockBackendServer;
  let serverUrl: string;
  let chatService: ChatAPIService;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const { url } = await backend.start(0);
    serverUrl = url;
    chatService = new ChatAPIService(serverUrl, "dev-mcp-key-12345");
  });

  afterAll(async () => {
    await backend.stop();
  });

  beforeEach(() => {
    backend.resetState();
  });

  it("Test 6.1: createSession — creates new session and unwraps standard Go Fiber envelope", async () => {
    const session = await chatService.createSession({
      user_id: "pimpinan-bapenda-01",
      title: "Evaluasi Pacing PKB Q4",
    });

    expect(session).toBeDefined();
    expect(session.id).toBeTruthy();
    expect(session.user_id).toBe("pimpinan-bapenda-01");
    expect(session.title).toBe("Evaluasi Pacing PKB Q4");
    expect(session.total_tokens).toBe(0);
    expect(session.created_at).toBeTruthy();
  });

  it("Test 6.2: getSessions — retrieves session list and filters by user_id", async () => {
    await chatService.createSession({ user_id: "user-alpha", title: "Sesi Alpha 1" });
    await chatService.createSession({ user_id: "user-alpha", title: "Sesi Alpha 2" });
    await chatService.createSession({ user_id: "user-beta", title: "Sesi Beta 1" });

    // Retrieve all sessions
    const allSessions = await chatService.getSessions();
    expect(allSessions).toHaveLength(3);

    // Retrieve filtered sessions for user-alpha
    const alphaSessions = await chatService.getSessions("user-alpha");
    expect(alphaSessions).toHaveLength(2);
    expect(alphaSessions.every((s) => s.user_id === "user-alpha")).toBe(true);
  });

  it("Test 6.3: saveMessage — persists user prompt and assistant response with FinOps token audit", async () => {
    const session = await chatService.createSession({
      user_id: "pimpinan-01",
      title: "Audit Test",
    });

    // 1. Save user message
    const userMsg = await chatService.saveMessage(session.id, {
      role: "user",
      content: "Berapa estimasi shortfall Depok?",
    });
    expect(userMsg.role).toBe("user");
    expect(userMsg.content).toBe("Berapa estimasi shortfall Depok?");

    // 2. Save assistant message with usage tokens
    const assistantMsg = await chatService.saveMessage(session.id, {
      role: "assistant",
      content: "Estimasi shortfall Depok adalah Rp 39,80 Miliar.",
      model_name: "gpt-6-luna",
      tool_name: "get_executive_insight",
      prompt_tokens: 1200,
      completion_tokens: 300,
      latency_ms: 820,
    });

    expect(assistantMsg.role).toBe("assistant");
    expect(assistantMsg.prompt_tokens).toBe(1200);
    expect(assistantMsg.completion_tokens).toBe(300);
    expect(assistantMsg.total_tokens).toBe(1500);
    expect(assistantMsg.estimated_cost_usd).toBeGreaterThan(0);
  });

  it("Test 6.4: getMessages — retrieves session messages with pagination limits", async () => {
    const session = await chatService.createSession({
      user_id: "pimpinan-01",
      title: "Pagination Test",
    });

    for (let i = 1; i <= 5; i++) {
      await chatService.saveMessage(session.id, {
        role: "user",
        content: `Pertanyaan ke-${i}`,
      });
    }

    // Limit 3
    const page1 = await chatService.getMessages(session.id, 3, 0);
    expect(page1).toHaveLength(3);
    expect(page1[0].content).toBe("Pertanyaan ke-1");

    // Offset 3, limit 3
    const page2 = await chatService.getMessages(session.id, 3, 3);
    expect(page2).toHaveLength(2);
    expect(page2[0].content).toBe("Pertanyaan ke-4");
  });

  it("Test 6.5: getFinOpsStats — aggregates ledger tokens, IDR conversions, and budget metrics", async () => {
    const session = await chatService.createSession({
      user_id: "pimpinan-01",
      title: "Stats Test",
    });

    await chatService.saveMessage(session.id, {
      role: "assistant",
      content: "Jawaban analitis",
      prompt_tokens: 2000,
      completion_tokens: 500,
    });

    const stats = await chatService.getFinOpsStats("30d");

    expect(stats.total_sessions).toBeGreaterThanOrEqual(1);
    expect(stats.total_prompt_tokens).toBeGreaterThanOrEqual(2000);
    expect(stats.total_completion_tokens).toBeGreaterThanOrEqual(500);
    expect(stats.exchange_rate_usd_idr).toBe(16400);
    expect(stats.total_cost_idr).toBeGreaterThan(0);
    expect(stats.budget_status?.status).toBe("NORMAL");
  });

  it("Test 6.6: Error handling — throws descriptive errors on 400 Bad Request and 404 Not Found", async () => {
    // Missing user_id on session creation
    await expect(
      chatService.createSession({ user_id: "", title: "Invalid" })
    ).rejects.toThrow("Missing required field 'user_id'");

    // Non-existent session message saving
    await expect(
      chatService.saveMessage("non-existent-session-id", {
        role: "user",
        content: "Hello",
      })
    ).rejects.toThrow("Session not found");
  });
});
