/**
 * jsonrpc.test.ts
 * Tier 1 Feature Suite: JSON-RPC 2.0 Multiplexing & Correlation
 * Requirements:
 * - JSON-RPC 2.0 initialize handshake conforming to MCP 2024-11-05
 * - notifications/initialized confirmation (unidirectional notification)
 * - tools/call request-response ID correlation across async SSE multiplexed frames
 * - Error code propagation (e.g. -32601 Method Not Found, tool errors)
 * - Multiplexed concurrent calls with interleaved request IDs
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { BestrongMCPClient } from "../harness/clientAdapter";

describe("Tier 1 (Feature) — JSON-RPC 2.0 Multiplexing & ID Correlation", () => {
  let backend: MockBackendServer;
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
  });

  it("Test 3.1: Initialize handshake — sends protocolVersion '2024-11-05' and verifies server capabilities", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();

    // Verify client state is fully connected after handshake
    expect(client.isConnected()).toBe(true);

    const history = backend.getRequestHistory();
    const postMessages = history.filter((h) => h.path.includes("/bestrong-ai/mcp/messages"));
    expect(postMessages.length).toBeGreaterThanOrEqual(2);

    const initReq = postMessages.find((m) => m.body?.method === "initialize");
    expect(initReq).toBeDefined();
    expect(initReq!.body.params.protocolVersion).toBe("2024-11-05");
    expect(initReq!.body.params.capabilities.tools).toBeDefined();

    client.disconnect();
  });

  it("Test 3.2: Initialized notification — emits notifications/initialized notification without response ID", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();

    const history = backend.getRequestHistory();
    const notifReq = history.find((h) => h.body?.method === "notifications/initialized");
    expect(notifReq).toBeDefined();
    expect(notifReq!.body.id).toBeUndefined(); // Notifications MUST omit id
    expect(notifReq!.body.jsonrpc).toBe("2.0");

    client.disconnect();
  });

  it("Test 3.3: Request-Response ID correlation — matches responses to corresponding pending requests", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();

    const res1Promise = client.callTool("get_executive_insight", { kd_wil: "all" });
    const res2Promise = client.callTool("get_multi_horizon_forecast", { kd_wil: "all", horizon: "tomorrow" });

    const [res1, res2]: [any, any] = await Promise.all([res1Promise, res2Promise]);

    expect(res1.kd_wil).toBe("all");
    expect(res1.target_tahunan_formatted).toContain("Triliun");

    expect(res2.kd_wil).toBe("all");
    expect(res2.projections.tomorrow.horizon).toBe("T+1");

    client.disconnect();
  });

  it("Test 3.4: Error code propagation — receives and propagates JSON-RPC error details", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();

    // Calling an unregistered RPC method
    await expect(
      client.sendRPC("unregistered_system_method", { param1: "test" })
    ).rejects.toThrow("Method not found: unregistered_system_method");

    client.disconnect();
  });

  it("Test 3.5: Multiplexed concurrent calls — executes multiple concurrent tools without cross-talk", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();

    // 4 concurrent tool calls
    const p1 = client.callTool<any>("get_executive_insight", { kd_wil: "20100" });
    const p2 = client.callTool<any>("get_seasonal_forecast", { kd_wil: "all" });
    const p3 = client.callTool<any>("get_kinerja_growth", { mode: "harian", date: "2026-11-18" });
    const p4 = client.callTool<any>("get_spatial_ranking", { kd_wil: "20100" });

    const [r1, r2, r3, r4] = await Promise.all([p1, p2, p3, p4]);

    expect(r1.nama_wilayah).toBe("KOTA DEPOK");
    expect(r2.model_name).toContain("Seasonal");
    expect(r3.mode).toBe("harian");
    expect(r4.rankings.provinsi.rank).toBe(4);

    client.disconnect();
  });

  it("Test 3.6: Tool exception handling — tool execution failures return error details cleanly", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();

    // Spatial ranking with 'all' kd_wil must fail with clear descriptive message
    await expect(
      client.callTool("get_spatial_ranking", { kd_wil: "all" })
    ).rejects.toThrow("tidak boleh 'all'");

    client.disconnect();
  });
});
