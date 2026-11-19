/**
 * app/api/chat/route.ts
 * Next.js App Router BFF Route Handler for BE STRONG Copilot (AI-FE).
 *
 * Implements Section 6.2 of FRONTEND_MCP_AGENT_INTEGRATION.md:
 * - Server-only credential isolation (Zero API Key Leak)
 * - Go REST backend session creation & user prompt persistence
 * - SSE MCP Client transport with dynamic discovery
 * - Autonomous agentic tool calling loop with deterministic fiscal persona
 * - FinOps cost calculation and assistant audit persistence
 * - Safe socket disconnection in finally block
 */

import { NextRequest, NextResponse } from "next/server";
import { BestrongMCPClient } from "@/lib/mcp/BestrongMCPClient";
import { runAgenticChatLoop, OPENMAUSBOT_SYSTEM_PROMPT } from "@/lib/mcp/agenticLoop";
import { ChatAPIService } from "@/lib/services/chatApiService";
import { calculateFinOpsCost } from "@/lib/services/finopsCalculator";
import type { ChatApiResponse, ChatApiRequest } from "@/lib/types/chat";

export const runtime = "nodejs";
export const maxDuration = 60; // Next.js Serverless execution limit 60 seconds

export async function POST(req: NextRequest) {
  try {
    const body: Partial<ChatApiRequest> | null = await req.json().catch(() => null);

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: true, message: "Parameter 'query' wajib diisi." },
        { status: 400 }
      );
    }

    const { sessionId, query, history = [], userId = "default-user" } = body;

    // Request validation: query must be a non-empty string
    if (!query || typeof query !== "string" || !query.trim()) {
      return NextResponse.json(
        { error: true, message: "Parameter 'query' wajib diisi." },
        { status: 400 }
      );
    }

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

    // 2. Persist user prompt to Go Backend REST / Supabase ledger
    await chatApi.saveMessage(activeSessionId, {
      role: "user",
      content: query,
    });

    // 3. Establish MCP client transport to Go Backend via SSE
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

      // 4. Run Autonomous Agentic Tool Calling Loop
      const agentResult = await runAgenticChatLoop(
        query,
        fullHistory,
        mcpClient,
        OPENAI_API_KEY,
        MODEL_NAME
      );

      // 5. Calculate FinOps token cost ledger
      const finops = calculateFinOpsCost(
        agentResult.promptTokens,
        agentResult.completionTokens,
        agentResult.modelName
      );

      // 6. Persist assistant synthesis & audit metrics to Go Backend REST API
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

      // 7. Return standardized ChatApiResponse JSON envelope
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

      return NextResponse.json(responsePayload);
    } finally {
      // Always disconnect MCP client to prevent dangling SSE sockets
      mcpClient.disconnect();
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
