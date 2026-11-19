/**
 * sse-transport.test.ts
 * Tier 1 Feature Suite: MCP SSE Transport & Lifecycle
 * Requirements:
 * - Dynamic discovery of event 'endpoint' from server
 * - Connection lifecycle states: DISCONNECTED -> CONNECTING -> CONNECTED
 * - Message stream parsing of JSON-RPC events
 * - Reconnect backoff behavior upon network interruptions
 * - URL normalization (/bestrong-ai/mcp/sse subpath handling)
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { BestrongMCPClient, MCPConnectionState } from "../harness/clientAdapter";

describe("Tier 1 (Feature) — SSE Transport & Connection Lifecycle", () => {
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

  it("Test 2.1: Dynamic discovery — receives 'endpoint' event and extracts POST message URL", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 5000,
    });

    expect(client.getState()).toBe("DISCONNECTED");
    expect(client.getPostMessageUrl()).toBeNull();

    await client.connect();

    expect(client.getState()).toBe("CONNECTED");
    expect(client.isConnected()).toBe(true);

    const postUrl = client.getPostMessageUrl();
    expect(postUrl).toBeDefined();
    expect(postUrl!).toContain("/bestrong-ai/mcp/messages?sessionId=");

    client.disconnect();
    expect(client.getState()).toBe("DISCONNECTED");
  });

  it("Test 2.2: Connection Lifecycle — transitions DISCONNECTED -> CONNECTING -> CONNECTED", async () => {
    const states: MCPConnectionState[] = [];

    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      onStateChange: (state) => {
        states.push(state);
      },
    });

    expect(client.getState()).toBe("DISCONNECTED");

    await client.connect();

    expect(states).toContain("CONNECTING");
    expect(states).toContain("CONNECTED");
    expect(client.getState()).toBe("CONNECTED");

    client.disconnect();
    expect(states).toContain("DISCONNECTED");
  });

  it("Test 2.3: Message stream parsing — correctly parses SSE event: message frames", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 5000,
    });

    await client.connect();

    // Call a tool to trigger an SSE 'message' frame
    const result: any = await client.callTool("get_executive_insight", {
      kd_wil: "all",
      detail_level: "summary",
    });

    expect(result).toBeDefined();
    expect(result.kd_wil).toBe("all");
    expect(result.data_source_tier).toBe("LIVE_CENTRAL");
    expect(result.target_tahunan_formatted).toContain("Triliun");

    client.disconnect();
  });

  it("Test 2.4: URL Normalization — handles base URLs with or without trailing slash and /bestrong-ai prefix", async () => {
    // URL with trailing slashes
    const client1 = new BestrongMCPClient({
      baseUrl: `${serverUrl}///`,
      authToken: "dev-mcp-key-12345",
    });
    await client1.connect();
    expect(client1.isConnected()).toBe(true);
    expect(client1.getPostMessageUrl()).toContain("/bestrong-ai/mcp/messages");
    client1.disconnect();

    // URL already containing /bestrong-ai
    const client2 = new BestrongMCPClient({
      baseUrl: `${serverUrl}/bestrong-ai`,
      authToken: "dev-mcp-key-12345",
    });
    await client2.connect();
    expect(client2.isConnected()).toBe(true);
    expect(client2.getPostMessageUrl()).toContain("/bestrong-ai/mcp/messages");
    client2.disconnect();
  });

  it("Test 2.5: Reconnect backoff behavior — attempts reconnection and emits RECONNECTING state", async () => {
    const stateHistory: MCPConnectionState[] = [];

    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      reconnectIntervalMs: 100,
      maxReconnectAttempts: 2,
      onStateChange: (state) => {
        stateHistory.push(state);
      },
    });

    await client.connect();
    expect(client.getState()).toBe("CONNECTED");

    // Close all server SSE streams to trigger network error on client
    backend.resetState();

    // Give time for error handler & backoff attempt to trigger
    await new Promise((r) => setTimeout(r, 400));

    expect(stateHistory).toContain("RECONNECTING");

    client.disconnect();
  });

  it("Test 2.6: Explicit Disconnect — cleanly terminates connection without re-triggering auto-reconnect", async () => {
    let reconnectTriggered = false;

    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      onStateChange: (state) => {
        if (state === "RECONNECTING") reconnectTriggered = true;
      },
    });

    await client.connect();
    expect(client.isConnected()).toBe(true);

    client.disconnect();
    expect(client.getState()).toBe("DISCONNECTED");

    // Wait to verify no auto-reconnect fires after explicit disconnect
    await new Promise((r) => setTimeout(r, 200));
    expect(reconnectTriggered).toBe(false);
  });
});
