/**
 * app/api/chat/route.ts
 * Next.js App Router BFF Route Handler for BE STRONG Copilot (AI-FE).
 *
 * Implements Unified AI Gateway Integration:
 * - Priority 1: Server-Side AI Gateway (POST /api/v1/chat/completions) with SSE streaming,
 *   atomic turn windowing, zero API key leak, and server-side FinOps audit.
 * - Priority 2 (Graceful Fallback): Local Autonomous Agentic Loop via BestrongMCPClient
 *   and OpenAI SDK for offline test harness compatibility.
 * - Dual Mode Output: Pipes real-time SSE stream when requested or returns standardized
 *   ChatApiResponse JSON envelope.
 */

import { NextRequest, NextResponse } from "next/server";
import { BestrongMCPClient } from "@/lib/mcp/BestrongMCPClient";
import { runAgenticChatLoop, OPENMAUSBOT_SYSTEM_PROMPT } from "@/lib/mcp/agenticLoop";
import { ChatAPIService } from "@/lib/services/chatApiService";
import { calculateFinOpsCost } from "@/lib/services/finopsCalculator";
import type {
  ChatApiResponse,
  ChatApiRequest,
  ChatModelTier,
} from "@/lib/types/chat";

export const runtime = "nodejs";
export const maxDuration = 60; // Next.js Serverless execution limit 60 seconds

function resolveGoCompletionsUrl(baseUrl: string): string {
  let clean = baseUrl.replace(/\/+$/, "");
  if (clean.endsWith("/api/v1")) {
    return `${clean}/chat/completions`;
  }
  if (clean.endsWith("/bestrong-ai")) {
    return `${clean}/api/v1/chat/completions`;
  }
  return `${clean}/api/v1/chat/completions`;
}

async function sseToChatApiResponse(
  stream: ReadableStream<Uint8Array>,
  sessionId: string,
  modelName: string
): Promise<ChatApiResponse> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let currentEvent = "message";
  const toolCalls: Array<{ name: string; args: Record<string, unknown>; result: unknown }> = [];
  let doneData: any = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          const raw = line.slice(5).trim();
          if (!raw || raw === "[DONE]") continue;
          try {
            const parsed = JSON.parse(raw);
            if (currentEvent === "tool_start") {
              toolCalls.push({
                name: parsed.tool || parsed.name || "analytical_tool",
                args: parsed.args || {},
                result: parsed,
              });
            } else if (currentEvent === "delta" && parsed.content) {
              content += parsed.content;
            } else if (currentEvent === "done") {
              doneData = parsed;
            }
          } catch {
            // Non-JSON SSE line
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  const promptTokens = doneData?.prompt_tokens || 0;
  const completionTokens = doneData?.completion_tokens || 0;
  const totalTokens = doneData?.total_tokens || (promptTokens + completionTokens);
  const finops = calculateFinOpsCost(promptTokens, completionTokens, doneData?.model || modelName);

  return {
    sessionId,
    content,
    toolCalls: toolCalls.length > 0 ? toolCalls : doneData?.tool_calls,
    finops: {
      promptTokens,
      completionTokens,
      totalTokens,
      costUsd: doneData?.cost_usd ?? finops.totalCostUsd,
      costIdr: doneData?.cost_idr ?? finops.totalCostIdr,
      formattedIdr: doneData?.formatted_idr ?? finops.formattedIdr,
      model: doneData?.model || modelName,
    },
    latencyMs: doneData?.latency_ms || 0,
    error: false,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body: Partial<ChatApiRequest> | null = await req.json().catch(() => null);

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: true, message: "Parameter 'query' wajib diisi." },
        { status: 400 }
      );
    }

    const {
      sessionId,
      query,
      history = [],
      userId = "pimpinan-bapenda",
      tier = "fast",
      stream: clientWantsStream = false,
    } = body;

    // Request validation: query must be a non-empty string
    if (!query || typeof query !== "string" || !query.trim()) {
      return NextResponse.json(
        { error: true, message: "Parameter 'query' wajib diisi." },
        { status: 400 }
      );
    }

    const wantsSSE =
      clientWantsStream || (req.headers.get("accept") || "").includes("text/event-stream");

    // Server-only environment variables (strictly isolated from browser bundles)
    const MCP_BASE_URL =
      process.env.MCP_BASE_URL || "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai";
    const MCP_AUTH_TOKEN =
      process.env.BESTRONG_MCP_TOKEN || process.env.MCP_AUTH_TOKEN || "dev-mcp-key-12345";
    const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
    const MODEL_NAME = process.env.LLM_MODEL || process.env.AI_MODEL_NAME || "gpt-6-luna";

    const chatApi = new ChatAPIService(MCP_BASE_URL, MCP_AUTH_TOKEN);

    // 1. Ensure active chat session exists or provision a new one via Go REST backend
    let activeSessionId = sessionId;
    if (!activeSessionId) {
      const trimmedTitle = query.trim();
      const newSession = await chatApi.createSession({
        user_id: userId,
        title: trimmedTitle.slice(0, 50) + (trimmedTitle.length > 50 ? "..." : ""),
      });
      activeSessionId = newSession.id;
    }

    // 2. PRIORITY 1: Forward to Go Backend Server-Side AI Gateway (POST /api/v1/chat/completions)
    // Note: The Go Gateway usecase automatically persists the user message in its database upon receiving completions.
    // To minimize Time-to-First-Token (TTFT) latency by 300-500ms and avoid duplicate messages,
    // we only call saveMessage in Priority 2 Fallback if the Go Gateway is unreachable.
    const gatewayUrl =
      process.env.BESTRONG_CHAT_COMPLETIONS_URL || resolveGoCompletionsUrl(MCP_BASE_URL);

    let gatewaySuccess = false;
    try {
      const gatewayController = new AbortController();
      const timeoutId = setTimeout(() => gatewayController.abort(), 60000);

      const gatewayRes = await fetch(gatewayUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${MCP_AUTH_TOKEN}`,
          "BeStrong-API-Key": MCP_AUTH_TOKEN,
          "X-User-ID": userId,
          "Accept": "text/event-stream, application/json",
        },
        body: JSON.stringify({
          session_id: activeSessionId,
          message: query,
          tier: tier as ChatModelTier,
        }),
        signal: gatewayController.signal,
      });

      clearTimeout(timeoutId);

      if (gatewayRes.ok) {
        gatewaySuccess = true;
        const contentType = gatewayRes.headers.get("content-type") || "";

        if (wantsSSE && contentType.includes("text/event-stream") && gatewayRes.body) {
          // Stream directly to the browser
          return new Response(gatewayRes.body, {
            headers: {
              "Content-Type": "text/event-stream",
              "Cache-Control": "no-cache, no-transform",
              Connection: "keep-alive",
            },
          });
        }

        if (contentType.includes("text/event-stream") && gatewayRes.body) {
          // Client asked for JSON: buffer SSE and convert to standardized envelope
          const aggregated = await sseToChatApiResponse(
            gatewayRes.body,
            activeSessionId,
            MODEL_NAME
          );
          return NextResponse.json(aggregated);
        }

        // Standard JSON response from Gateway
        const jsonBody = await gatewayRes.json().catch(() => null);
        if (jsonBody) {
          return NextResponse.json(jsonBody);
        }
      } else if (gatewayRes.status === 400 || gatewayRes.status === 403 || gatewayRes.status === 429) {
        // Explicit rejection from Go Gateway guardrail (e.g. Budget cutoff or Auth forbidden)
        const errorData = await gatewayRes.json().catch(() => ({}));
        return NextResponse.json(
          {
            error: true,
            message:
              errorData.message ||
              errorData.error ||
              `Akses ditolak oleh AI Gateway (HTTP ${gatewayRes.status}).`,
          },
          { status: gatewayRes.status }
        );
      }
    } catch {
      // Gateway unreachable or timed out -> gracefully fall back to local agentic loop
      gatewaySuccess = false;
    }

    // 4. PRIORITY 2 (FALLBACK): Autonomous Local Agentic Loop via BestrongMCPClient
    if (!gatewaySuccess) {
      // In fallback mode, persist user prompt to Go Backend REST / Supabase ledger
      await chatApi
        .saveMessage(activeSessionId, {
          role: "user",
          content: query,
        })
        .catch((err) => console.warn("Fallback: Gagal menyimpan user message ke REST:", err));

      const mcpClient = new BestrongMCPClient({
        baseUrl: MCP_BASE_URL,
        authToken: MCP_AUTH_TOKEN,
        timeoutMs: 12000,
      });

      try {
        await mcpClient.connect();

        // Ensure system persona is present if not already in conversation history
        const hasSystemMessage =
          Array.isArray(history) && (history as any[]).some((msg) => msg.role === "system");
        const fullHistory: Array<{
          role: "system" | "user" | "assistant" | "tool";
          content: string;
          [key: string]: any;
        }> = hasSystemMessage
          ? (history as any)
          : [{ role: "system", content: OPENMAUSBOT_SYSTEM_PROMPT }, ...history];

        // Run Autonomous Agentic Tool Calling Loop
        const agentResult = await runAgenticChatLoop(
          query,
          fullHistory,
          mcpClient,
          OPENAI_API_KEY,
          MODEL_NAME
        );

        // Calculate FinOps token cost ledger
        const finops = calculateFinOpsCost(
          agentResult.promptTokens,
          agentResult.completionTokens,
          agentResult.modelName
        );

        // Persist assistant synthesis & audit metrics to Go Backend REST API
        const primaryTool = agentResult.toolCallsExecuted[0]?.toolName;
        const primaryPayload = agentResult.toolCallsExecuted[0]?.output;
        const formattedPayload =
          typeof primaryPayload === "object" && primaryPayload !== null
            ? (primaryPayload as Record<string, unknown>)
            : null;

        await chatApi.saveMessage(activeSessionId, {
          role: "assistant",
          content: agentResult.content,
          model_name: agentResult.modelName,
          tool_name: primaryTool,
          tool_payload: formattedPayload,
          prompt_tokens: agentResult.promptTokens,
          completion_tokens: agentResult.completionTokens,
          latency_ms: agentResult.latencyMs,
        });

        // Build standardized response
        const responsePayload: ChatApiResponse = {
          sessionId: activeSessionId,
          content: agentResult.content,
          toolCalls: agentResult.toolCallsExecuted.map((tc) => ({
            name: tc.toolName,
            args: tc.args,
            result: tc.output,
          })),
          finops: {
            promptTokens: agentResult.promptTokens,
            completionTokens: agentResult.completionTokens,
            totalTokens: agentResult.totalTokens,
            costUsd: finops.totalCostUsd,
            costIdr: finops.totalCostIdr,
            formattedIdr: finops.formattedIdr,
            model: agentResult.modelName,
          },
          latencyMs: agentResult.latencyMs,
          error: false,
        };

        // If client requested SSE streaming, synthesize an SSE response
        if (wantsSSE) {
          const encoder = new TextEncoder();
          const stream = new ReadableStream({
            start(controller) {
              if (primaryTool) {
                controller.enqueue(
                  encoder.encode(`event: tool_start\ndata: ${JSON.stringify({ tool: primaryTool })}\n\n`)
                );
              }
              controller.enqueue(
                encoder.encode(`event: delta\ndata: ${JSON.stringify({ content: agentResult.content })}\n\n`)
              );
              controller.enqueue(
                encoder.encode(`event: done\ndata: ${JSON.stringify(responsePayload)}\n\n`)
              );
              controller.close();
            },
          });

          return new Response(stream, {
            headers: {
              "Content-Type": "text/event-stream",
              "Cache-Control": "no-cache, no-transform",
              Connection: "keep-alive",
            },
          });
        }

        return NextResponse.json(responsePayload);
      } finally {
        mcpClient.disconnect();
      }
    }
  } catch (error: any) {
    console.error("Kesalahan pada BFF /api/chat:", error);
    return NextResponse.json(
      {
        error: true,
        message: error?.message || "Terjadi kesalahan internal pada pemrosesan AI Copilot.",
      },
      { status: 500 }
    );
  }
}
