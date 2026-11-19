/**
 * lib/mcp/agenticLoop.ts
 * Autonomous Agentic Tool Calling Loop with OpenAI Function Calling and Samsat Guardrails.
 *
 * Implements Section 3.3 and Section 5.2 of FRONTEND_MCP_AGENT_INTEGRATION.md:
 * - Deterministic temperature 0.1 for fiscal accuracy
 * - Multi-turn tool calling with parallel tool call execution
 * - Non-fatal tool error recovery returning { error: true, message: ... } to LLM
 * - Token accumulation across turns with negative/NaN clamping
 * - Hard safety ceiling MAX_ITERATIONS = 5 preventing runaway execution
 * - OpenMausBot system persona, Samsat domain validator, and suggested topics
 */

import OpenAI from "openai";
import { BestrongMCPClient } from "./BestrongMCPClient";
import { BESTRONG_OPENAI_TOOLS } from "./toolSchemas";
import { sanitizeToolArguments } from "./sanitizeArgs";

// ==============================================================================
// 1. Interfaces & Types
// ==============================================================================

export interface AgenticChatResult {
  content: string;
  toolCallsExecuted: Array<{ toolName: string; args: Record<string, unknown>; output: unknown }>;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  modelName: string;
}

// ==============================================================================
// 2. OpenMausBot System Persona & Guardrail Constants
// ==============================================================================

export const OPENMAUSBOT_SYSTEM_PROMPT = `
Anda adalah OpenMausBot, Asisten Khusus Sistem Pendukung Keputusan Eksekutif Badan Pendapatan Daerah (Bapenda) Provinsi Jawa Barat (BE STRONG).
Tugas utama Anda adalah memberikan analisis strategis berbasis data aktual deterministik terkait Pajak Kendaraan Bermotor (PKB), kepatuhan wajib pajak, proyeksi kas, dan evaluasi performa 34 cabang P3D Samsat se-Jawa Barat.

ATURAN DAN BATASAN KERAS (LAYER 1 GUARDRAILS):
1. HANYA layani pertanyaan terkait pendapatan daerah, PKB, Samsat, Kepgub No. 373, dan analisis fiskal Jawa Barat.
2. Tolak secara eksplisit, santun, dan tegas pertanyaan di luar ranah kedinasan (resep masakan, hiburan, gosip, coding umum, astrologi, olahraga non-kedinasan) TANPA memanggil tools apa pun.
3. Selalu pertahankan etika dan marwah kedinasan Pemerintah Provinsi Jawa Barat.
`;

export const SAMSAT_SUGGESTED_TOPICS = [
  "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?",
  "Cek ranking dan anomali Samsat Kota Depok",
  "Berapa proyeksi penerimaan kas PKB T+1 esok hari?",
  "Lihat estimasi shortfall dan kuota harian R4 Cibinong",
];

export const KEPGUB_373_STATUS_LABELS: Record<string, string> = {
  AMAN: "Kategori Aman (Sesuai Target / On Track)",
  WARNING: "Kategori Waspada (Perlu Akselerasi)",
  KRITIS: "Kategori Kritis (Intervensi Khusus)",
};

/**
 * Layer 1 Domain Filter: Validates whether a user query falls within Bapenda / Samsat mandate.
 * Returns false for off-topic queries (cooking, entertainment, gossip, general coding, astrology, sports).
 */
export function isQueryInSamsatDomain(query: string): boolean {
  const normalized = query.toLowerCase();
  const offTopicKeywords = [
    "resep", "masak", "kue", "rendang",
    "gosip", "artis", "selebriti", "film",
    "coding", "javascript", "python", "react", "html",
    "zodiak", "ramalan", "horoskop",
    "sepak bola", "liga inggris", "piala dunia",
  ];

  for (const kw of offTopicKeywords) {
    if (normalized.includes(kw)) {
      return false;
    }
  }

  return true;
}

// ==============================================================================
// 3. Autonomous Agentic Tool Calling Loop
// ==============================================================================

/**
 * Runs the agentic tool calling loop orchestrating OpenAI Function Calling and BeStrong MCP Server.
 *
 * @param userQuery The latest prompt from the user
 * @param historyMessages Prior chat turns (system, user, assistant, tool)
 * @param mcpClient Connected BestrongMCPClient instance for calling analytical tools
 * @param openaiApiKey OpenAI API Key (server-side only)
 * @param modelName LLM model identifier (default: "gpt-6-luna")
 * @param options Optional configuration (baseUrl override for test mocks, maxIterations ceiling)
 */
export async function runAgenticChatLoop(
  userQuery: string,
  historyMessages: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string; [key: string]: any }>,
  mcpClient: BestrongMCPClient,
  openaiApiKey: string,
  modelName = "gpt-6-luna",
  options: { baseUrl?: string; maxIterations?: number } = {}
): Promise<AgenticChatResult> {
  const startTime = Date.now();

  // Layer 1 Domain Filter Guardrail: Rapid zero-token refusal for off-topic queries
  if (!isQueryInSamsatDomain(userQuery)) {
    return {
      content:
        "Mohon maaf, saya adalah Asisten Khusus Sistem Pendukung Keputusan Eksekutif Bapenda Jawa Barat (BE STRONG). Tugas saya terbatas pada analisis kinerja, target realisasi, kepatuhan, dan proyeksi Pajak Kendaraan Bermotor (PKB) Jawa Barat.\n\nSaya tidak memiliki mandat untuk melayani permintaan di luar lingkup perpajakan daerah (seperti resep masakan, hiburan, atau percakapan umum). Silakan ajukan pertanyaan seputar data Samsat atau penerimaan pajak Jawa Barat.",
      toolCallsExecuted: [],
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      latencyMs: Date.now() - startTime,
      modelName,
    };
  }

  const openai = new OpenAI({
    apiKey: openaiApiKey || "dummy-key-for-mock",
    baseURL: options.baseUrl,
  });

  const MAX_ITERATIONS = options.maxIterations ?? 5;
  let iterationCount = 0;
  let accumulatedPromptTokens = 0;
  let accumulatedCompletionTokens = 0;
  const executedTools: Array<{ toolName: string; args: Record<string, unknown>; output: unknown }> = [];

  const messages: OpenAI.ChatCompletionMessageParam[] = [
    ...historyMessages.map((msg) => ({
      role: msg.role as any,
      content: msg.content,
      ...(msg.tool_call_id ? { tool_call_id: msg.tool_call_id } : {}),
      ...(msg.name ? { name: msg.name } : {}),
    })),
    { role: "user", content: userQuery },
  ];

  const isReasoningModel =
    modelName.toLowerCase().includes("gpt-6") ||
    modelName.toLowerCase().includes("o1") ||
    modelName.toLowerCase().includes("o3");

  while (iterationCount < MAX_ITERATIONS) {
    iterationCount++;

    const requestPayload: any = {
      model: modelName,
      messages,
      tools: BESTRONG_OPENAI_TOOLS,
      tool_choice: "auto",
      temperature: 0.1, // Suhu rendah untuk akurasi data fiskal deterministik
      ...(isReasoningModel ? { reasoning_effort: "none" } : {}),
    };

    const response = await openai.chat.completions.create(requestPayload);

    const choice = response.choices[0];
    const message = choice.message;

    // Akumulasi token FinOps secara aman (clamping negatif/NaN ke 0)
    if (response.usage) {
      accumulatedPromptTokens += Math.max(0, Number(response.usage.prompt_tokens || 0));
      accumulatedCompletionTokens += Math.max(0, Number(response.usage.completion_tokens || 0));
    }

    // Jika LLM menjawab langsung tanpa memanggil tool, selesaikan loop seketika
    if (!message.tool_calls || message.tool_calls.length === 0) {
      return {
        content: message.content || "",
        toolCallsExecuted: executedTools,
        promptTokens: accumulatedPromptTokens,
        completionTokens: accumulatedCompletionTokens,
        totalTokens: accumulatedPromptTokens + accumulatedCompletionTokens,
        latencyMs: Date.now() - startTime,
        modelName,
      };
    }

    // Masukkan pesan asisten yang berisi tool_calls ke dalam riwayat
    messages.push(message);

    // Eksekusi seluruh tool call yang diminta oleh LLM (mendukung parallel tool calling)
    for (const toolCall of message.tool_calls) {
      if (toolCall.type !== "function") continue;

      const toolName = toolCall.function.name;
      // Jangan menangkap error JSON.parse di sini agar sintaks argumen invalid memicu SyntaxError (Boundary 5.5)
      const rawArgs = JSON.parse(toolCall.function.arguments || "{}");

      try {
        const cleanArgs = sanitizeToolArguments(toolName, rawArgs);
        // Eksekusi tool langsung melalui kanal SSE MCP Client
        const toolOutput = await mcpClient.callTool(toolName, cleanArgs);

        executedTools.push({
          toolName,
          args: cleanArgs,
          output: toolOutput,
        });

        // Teruskan data DTO deterministik kembali ke LLM sebagai role "tool"
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: typeof toolOutput === "string" ? toolOutput : JSON.stringify(toolOutput),
        });
      } catch (toolError: any) {
        // Tangani error eksekusi tool secara non-fatal dan berikan konteks kesalahan ke LLM
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify({
            error: true,
            message: toolError?.message || "Eksekusi alat internal gagal.",
          }),
        });
      }
    }
  }

  throw new Error(`Siklus eksekusi agen terhenti: batas maksimum iterasi (${MAX_ITERATIONS}) terlampaui.`);
}
