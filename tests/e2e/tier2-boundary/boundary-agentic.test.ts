/**
 * boundary-agentic.test.ts
 * Tier 2 Boundary Suite: Agentic Tool Loop Edge Cases
 * Boundary Tests:
 * - MAX_ITERATIONS = 5 strict ceiling aborting infinite loop attacks or hallucinations
 * - Empty LLM content response (null or empty string content)
 * - Tool returning non-JSON text output
 * - Tool throwing unhandled exception during loop execution
 * - Null or empty tool_calls array in LLM response
 * - Tool arguments with malformed JSON string
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { MockLlmServer, createMockOpenAICompletion } from "../harness/mockLlmServer";
import { BestrongMCPClient, runAgenticChatLoop } from "../harness/clientAdapter";

describe("Tier 2 (Boundary) — Agentic Tool Loop Edge Cases", () => {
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
  });

  afterAll(async () => {
    await backend.stop();
    await llmServer.stop();
  });

  beforeEach(async () => {
    backend.resetState();
    llmServer.clearQueue();
    llmServer.clearHistory();

    mcpClient = new BestrongMCPClient({
      baseUrl: backendUrl,
      authToken: "dev-mcp-key-12345",
    });
    await mcpClient.connect();
  });

  afterEach(() => {
    if (mcpClient) {
      mcpClient.disconnect();
    }
  });

  it("Boundary 5.1: Safety Ceiling — strictly aborts with error when MAX_ITERATIONS (5) is exceeded", async () => {
    // Queue 6 consecutive responses that always demand tool calls (infinite loop simulation)
    for (let i = 0; i < 6; i++) {
      llmServer.queueResponse(
        createMockOpenAICompletion({
          toolCalls: [{ name: "get_executive_insight", arguments: { kd_wil: "all" } }],
          promptTokens: 500,
          completionTokens: 50,
        })
      );
    }

    await expect(
      runAgenticChatLoop(
        "Infinite loop simulation",
        [],
        mcpClient,
        "mock-key",
        "gpt-6-luna",
        { baseUrl: llmUrl, maxIterations: 5 }
      )
    ).rejects.toThrow("batas maksimum iterasi (5) terlampaui");
  });

  it("Boundary 5.2: Empty LLM content response — handles null or empty content without crashing", async () => {
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: null,
        toolCalls: [],
      })
    );

    const result = await runAgenticChatLoop(
      "Test null content",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.content).toBe("");
    expect(result.toolCallsExecuted).toHaveLength(0);
  });

  it("Boundary 5.3: Tool returning non-JSON plain text — handles plain text output cleanly", async () => {
    backend.setToolHandler("get_executive_insight", () => {
      return "Plain text response from non-JSON tool output";
    });

    // 1st LLM call: demands tool call
    llmServer.queueResponse(
      createMockOpenAICompletion({
        toolCalls: [{ name: "get_executive_insight", arguments: { kd_wil: "all" } }],
      })
    );

    // 2nd LLM call: final synthesized narrative
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: "Tool processed plain text successfully.",
        toolCalls: [],
      })
    );

    const result = await runAgenticChatLoop(
      "Plain text test",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.content).toBe("Tool processed plain text successfully.");
    expect(result.toolCallsExecuted).toHaveLength(1);
  });

  it("Boundary 5.4: Tool throwing unhandled error — encapsulates error as tool result so loop completes", async () => {
    backend.setToolHandler("get_executive_insight", () => {
      throw new Error("Upstream Samsat Gateway Timeout 504");
    });

    // 1st LLM call: demands tool
    llmServer.queueResponse(
      createMockOpenAICompletion({
        toolCalls: [{ name: "get_executive_insight", arguments: { kd_wil: "all" } }],
      })
    );

    // 2nd LLM call: LLM receives error and informs user
    llmServer.queueResponse(
      createMockOpenAICompletion({
        content: "Mohon maaf, server Samsat sedang dalam pemeliharaan berkala.",
        toolCalls: [],
      })
    );

    const result = await runAgenticChatLoop(
      "Query during gateway failure",
      [],
      mcpClient,
      "mock-key",
      "gpt-6-luna",
      { baseUrl: llmUrl }
    );

    expect(result.content).toContain("pemeliharaan berkala");

    // History verifies tool response had error payload
    const history = llmServer.getRequestHistory();
    const secondReqBody = history[1].body;
    const toolMsg = secondReqBody.messages.find((m: any) => m.role === "tool");
    expect(toolMsg.content).toContain("error");
  });

  it("Boundary 5.5: Malformed JSON arguments in tool_calls function string", async () => {
    // Malformed JSON string in arguments (missing closing brace)
    const malformedCompletion = {
      id: "chatcmpl-malformed",
      object: "chat.completion",
      created: Date.now(),
      model: "gpt-6-luna",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_bad_json",
                type: "function",
                function: {
                  name: "get_executive_insight",
                  arguments: "{ kd_wil: 20100", // invalid json
                },
              },
            ],
          },
          finish_reason: "tool_calls",
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
    };

    llmServer.queueResponse(malformedCompletion);

    // Should reject or throw syntax error on JSON.parse
    await expect(
      runAgenticChatLoop(
        "Malformed tool args",
        [],
        mcpClient,
        "mock-key",
        "gpt-6-luna",
        { baseUrl: llmUrl }
      )
    ).rejects.toThrow();
  });
});
