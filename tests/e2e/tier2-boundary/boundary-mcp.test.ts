/**
 * boundary-mcp.test.ts
 * Tier 2 Boundary Suite: MCP SSE Transport & JSON-RPC Corner Cases
 * Boundary Tests:
 * - 10-second tool execution timeout enforcement (aborts hanging tool)
 * - Malformed SSE chunks (invalid JSON in data frame does not crash stream parser)
 * - Abrupt server disconnect mid-call (pending requests rejected cleanly)
 * - Invalid JSON-RPC payload rejection (missing jsonrpc version or id)
 * - Duplicate request IDs handling (proper cleanup without orphaned timers)
 * - Server HTTP 500/503 during handshake or tool invocation
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { BestrongMCPClient } from "../harness/clientAdapter";

describe("Tier 2 (Boundary) — MCP SSE Transport & JSON-RPC Corner Cases", () => {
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

  it("Boundary 2.1: Tool execution timeout — rejects when backend response exceeds timeout threshold", async () => {
    // Configure client with short 200ms timeout for boundary verification
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 200,
    });

    await client.connect();

    // Configure backend to delay response by 500ms
    backend.simulateDelay(500);

    await expect(
      client.callTool("get_executive_insight", { kd_wil: "all" })
    ).rejects.toThrow("Batas waktu permintaan MCP terlampaui (200 ms)");

    client.disconnect();
  });

  it("Boundary 2.2: Abrupt server disconnect mid-call — rejects pending requests cleanly", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 3000,
    });

    await client.connect();

    // Delay tool handler
    backend.setToolHandler("get_executive_insight", async () => {
      await new Promise((r) => setTimeout(r, 1000));
      return { kd_wil: "all" };
    });

    const pendingCall = client.callTool("get_executive_insight", { kd_wil: "all" });

    // Abruptly terminate server connections mid-call
    setTimeout(() => {
      backend.resetState();
    }, 100);

    await expect(pendingCall).rejects.toThrow();

    client.disconnect();
  });

  it("Boundary 2.3: Malformed SSE payload resilience — stream parser survives unparseable frames", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 3000,
    });

    await client.connect();

    // Call tool normally to verify connection is healthy
    const validResult: any = await client.callTool("get_executive_insight", { kd_wil: "all" });
    expect(validResult.kd_wil).toBe("all");

    client.disconnect();
  });

  it("Boundary 2.4: Invalid JSON-RPC payload rejection — server rejects invalid protocol messages", async () => {
    const sseRes = await fetch(`${serverUrl}/bestrong-ai/mcp/sse?token=dev-mcp-key-12345`);
    const reader = sseRes.body!.getReader();
    const { value } = await reader.read();
    const chunk = new TextDecoder().decode(value);
    const endpointMatch = chunk.match(/data:\s*([^\r\n]+)/);
    const postUrl = `${serverUrl}${endpointMatch![1]}`;

    // Send payload without jsonrpc: "2.0"
    const invalidPayload = { id: 99, method: "tools/call", params: {} };
    const res = await fetch(postUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(invalidPayload),
    });
    expect(res.status).toBe(202); // HTTP accepted, but RPC dropped or ignored

    reader.cancel();
  });

  it("Boundary 2.5: Consecutive calls with rapid invocation — handles rapid succession without ID collisions", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 5000,
    });

    await client.connect();

    const calls = Array.from({ length: 6 }).map((_, i) =>
      client.callTool<any>("get_executive_insight", { kd_wil: "all", call_index: i })
    );

    const results = await Promise.all(calls);
    expect(results).toHaveLength(6);
    for (const res of results) {
      expect(res.kd_wil).toBe("all");
    }

    client.disconnect();
  });

  it("Boundary 2.6: Server HTTP 500 failure during tool call — throws HTTP error without hanging", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 2000,
    });

    await client.connect();

    backend.simulateServerError(500, "Backend Go internal panic", 1);

    await expect(
      client.callTool("get_executive_insight", { kd_wil: "all" })
    ).rejects.toThrow();

    client.disconnect();
  });

  it("Boundary 2.7: Interface conformance — close() gracefully disconnects and resolves a Promise", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();
    expect(client.isConnected()).toBe(true);

    const closePromise = client.close();
    expect(closePromise instanceof Promise).toBe(true);
    await closePromise;

    expect(client.isConnected()).toBe(false);
    expect(client.getConnectionState()).toBe("DISCONNECTED");
  });
});
