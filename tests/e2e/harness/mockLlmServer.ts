/**
 * mockLlmServer.ts
 * Helpers and In-Process Mock HTTP Server for LLM Providers (OpenAI & Anthropic).
 * Generates mock completions, tool_calls, token usage, guardrail refusals,
 * and handles HTTP mock OpenAI endpoints for hermetic testing.
 */

import * as http from "node:http";
import * as crypto from "node:crypto";
import { URL } from "node:url";

export interface MockToolCall {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface MockOpenAIOptions {
  content?: string | null;
  toolCalls?: MockToolCall[];
  promptTokens?: number;
  completionTokens?: number;
  model?: string;
  finishReason?: "stop" | "tool_calls" | "length" | "refusal";
}

export interface MockAnthropicOptions {
  content?: string;
  toolCalls?: Array<{ id?: string; name: string; input: Record<string, unknown> }>;
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
  stopReason?: "end_turn" | "tool_use" | "max_tokens";
}

/**
 * Creates a standard OpenAI ChatCompletion payload conforming to OpenAI SDK structure.
 */
export function createMockOpenAICompletion(options: MockOpenAIOptions = {}) {
  const model = options.model || "gpt-6-luna";
  const promptTokens = options.promptTokens ?? 1200;
  const completionTokens = options.completionTokens ?? 300;
  const totalTokens = promptTokens + completionTokens;

  const hasTools = options.toolCalls && options.toolCalls.length > 0;
  const finishReason = options.finishReason || (hasTools ? "tool_calls" : "stop");

  const formattedToolCalls = hasTools
    ? options.toolCalls!.map((tc) => ({
        id: tc.id || `call_${crypto.randomBytes(8).toString("hex")}`,
        type: "function" as const,
        function: {
          name: tc.name,
          arguments: typeof tc.arguments === "string" ? tc.arguments : JSON.stringify(tc.arguments),
        },
      }))
    : undefined;

  return {
    id: `chatcmpl-${crypto.randomBytes(12).toString("hex")}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: options.content !== undefined ? options.content : hasTools ? null : "Jawaban narasi eksekutif default.",
          ...(formattedToolCalls ? { tool_calls: formattedToolCalls } : {}),
        },
        finish_reason: finishReason,
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
    },
  };
}

/**
 * Creates a standard Anthropic Message payload conforming to Anthropic SDK structure.
 */
export function createMockAnthropicMessage(options: MockAnthropicOptions = {}) {
  const model = options.model || "claude-3-7-sonnet";
  const inputTokens = options.inputTokens ?? 1200;
  const outputTokens = options.outputTokens ?? 300;
  const hasTools = options.toolCalls && options.toolCalls.length > 0;
  const stopReason = options.stopReason || (hasTools ? "tool_use" : "end_turn");

  const contentBlocks: Array<
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  > = [];

  if (options.content) {
    contentBlocks.push({ type: "text", text: options.content });
  }

  if (hasTools) {
    for (const tc of options.toolCalls!) {
      contentBlocks.push({
        type: "tool_use",
        id: tc.id || `toolu_${crypto.randomBytes(8).toString("hex")}`,
        name: tc.name,
        input: tc.input,
      });
    }
  }

  if (contentBlocks.length === 0) {
    contentBlocks.push({ type: "text", text: "Jawaban narasi default." });
  }

  return {
    id: `msg_${crypto.randomBytes(12).toString("hex")}`,
    type: "message",
    role: "assistant",
    model,
    content: contentBlocks,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    },
  };
}

/**
 * Creates a standard Layer 1 Guardrail Refusal payload (Samsat domain boundary).
 * Ensures zero tools are called and minimal tokens consumed.
 */
export function createMockRefusalResponse(customMessage?: string, model = "gpt-6-luna") {
  const refusalNarrative =
    customMessage ||
    "Mohon maaf, saya adalah Asisten Khusus Eksekutif Bapenda Jawa Barat (BE STRONG). Mandat saya terbatas secara eksklusif pada analisis target dan realisasi Pajak Kendaraan Bermotor (PKB) Jawa Barat. Pertanyaan di luar ranah fiskal dan Samsat tidak dapat kami layani.";

  return createMockOpenAICompletion({
    content: refusalNarrative,
    toolCalls: [],
    promptTokens: 48,
    completionTokens: 85,
    model,
    finishReason: "stop",
  });
}

/**
 * Creates SSE chunked streaming data matching OpenAI Chat Completions streaming format.
 */
export function createMockStreamingChunks(content: string, model = "gpt-6-luna"): string[] {
  const id = `chatcmpl-${crypto.randomBytes(8).toString("hex")}`;
  const words = content.split(" ");
  const chunks: string[] = [];

  // Initial role chunk
  chunks.push(
    `data: ${JSON.stringify({
      id,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
    })}\n\n`
  );

  // Content delta chunks
  for (let i = 0; i < words.length; i++) {
    const wordWithSpace = i === words.length - 1 ? words[i] : words[i] + " ";
    chunks.push(
      `data: ${JSON.stringify({
        id,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta: { content: wordWithSpace }, finish_reason: null }],
      })}\n\n`
    );
  }

  // Final stop chunk
  chunks.push(
    `data: ${JSON.stringify({
      id,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    })}\n\n`
  );
  chunks.push("data: [DONE]\n\n");

  return chunks;
}

/**
 * In-process Mock OpenAI HTTP Server.
 * Intercepts POST /v1/chat/completions (or /chat/completions) and returns queued responses.
 */
export class MockLlmServer {
  private server: http.Server | null = null;
  private port = 0;
  private baseUrl = "";
  private responseQueue: any[] = [];
  private requestHistory: Array<{
    timestamp: string;
    url: string;
    headers: http.IncomingHttpHeaders;
    body: any;
  }> = [];

  public getPort(): number {
    return this.port;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getRequestHistory() {
    return [...this.requestHistory];
  }

  public clearHistory(): void {
    this.requestHistory = [];
  }

  public queueResponse(response: any): void {
    this.responseQueue.push(response);
  }

  public queueToolCall(name: string, args: Record<string, unknown>, followupContent?: string): void {
    // 1. Tool call response
    this.queueResponse(
      createMockOpenAICompletion({
        toolCalls: [{ name, arguments: args }],
        promptTokens: 1100,
        completionTokens: 80,
      })
    );

    // 2. Subsequent completion response if provided
    if (followupContent) {
      this.queueResponse(
        createMockOpenAICompletion({
          content: followupContent,
          toolCalls: [],
          promptTokens: 1450,
          completionTokens: 280,
        })
      );
    }
  }

  public queueRefusal(customMessage?: string): void {
    this.queueResponse(createMockRefusalResponse(customMessage));
  }

  public clearQueue(): void {
    this.responseQueue = [];
  }

  public async start(desiredPort = 0): Promise<{ port: number; url: string }> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        await this.handleRequest(req, res);
      });

      this.server.on("error", (err) => {
        reject(err);
      });

      this.server.listen(desiredPort, "127.0.0.1", () => {
        const addr = this.server?.address();
        if (typeof addr === "object" && addr) {
          this.port = addr.port;
          this.baseUrl = `http://127.0.0.1:${this.port}/v1`;
          resolve({ port: this.port, url: this.baseUrl });
        } else {
          reject(new Error("Unable to obtain LLM server address"));
        }
      });
    });
  }

  public async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          this.server = null;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsed = new URL(req.url || "/", `http://127.0.0.1:${this.port}`);
    let bodyText = "";
    for await (const chunk of req) {
      bodyText += chunk;
    }

    let parsedBody: any = undefined;
    try {
      parsedBody = bodyText ? JSON.parse(bodyText) : undefined;
    } catch {
      parsedBody = bodyText;
    }

    this.requestHistory.push({
      timestamp: new Date().toISOString(),
      url: req.url || "/",
      headers: req.headers,
      body: parsedBody,
    });

    if (parsed.pathname === "/v1/chat/completions" || parsed.pathname === "/chat/completions") {
      // Check if streaming requested
      const isStream = parsedBody?.stream === true;

      const nextResp = this.responseQueue.shift() || createMockOpenAICompletion({
        content: "Default mock LLM response narrative.",
      });

      if (isStream) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        const content = nextResp.choices?.[0]?.message?.content || "Mock stream text";
        const chunks = createMockStreamingChunks(content, nextResp.model);
        for (const chunk of chunks) {
          res.write(chunk);
        }
        res.end();
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(nextResp));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: `Not found: ${req.method} ${parsed.pathname}` }));
  }
}
