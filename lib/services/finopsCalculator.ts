/**
 * lib/services/finopsCalculator.ts
 * Core FinOps token ledger calculation engine and currency conversion service for Bapenda Jabar AI Copilot.
 *
 * References:
 * - FRONTEND_MCP_AGENT_INTEGRATION.md (Section 4.3, lines 1406-1513)
 * - PROJECT.md (lines 73, 173-179)
 * - SCOPE.md (Milestone 3, lines 33-38)
 */

import type {
  ModelPricingDetails,
  FinOpsCalculationResult,
} from "@/lib/types/finops";
import type { ChatMessage } from "@/lib/types/chat";
import { formatIDR as baseFormatIDR } from "@/lib/utils/formatters";

export type { ModelPricingDetails, FinOpsCalculationResult };

/**
 * Fixed USD-to-IDR conversion rate as required by Bapenda FinOps specification.
 */
export const USD_TO_IDR_RATE = 16400;

/**
 * Official Model Pricing Table per 1M tokens.
 */
export const MODEL_PRICING_TABLE: Record<string, ModelPricingDetails> = {
  "gpt-6-luna": {
    promptPer1M: 0.15,
    completionPer1M: 0.60,
    tierName: "Efficiency Tier: GPT-6 Luna / Gemini Flash ($0.15 / $0.60 per 1M)",
  },
  "gemini-flash": {
    promptPer1M: 0.15,
    completionPer1M: 0.60,
    tierName: "Efficiency Tier: GPT-6 Luna / Gemini Flash ($0.15 / $0.60 per 1M)",
  },
  "claude-3-7-sonnet": {
    promptPer1M: 3.00,
    completionPer1M: 15.00,
    tierName: "Anthropic Claude 3.7 Sonnet Tier ($3.00 / $15.00 per 1M)",
  },
  "gpt-4o": {
    promptPer1M: 2.50,
    completionPer1M: 10.00,
    tierName: "OpenAI GPT-4o Tier ($2.50 / $10.00 per 1M)",
  },
  "gpt-6-series": {
    promptPer1M: 1.25,
    completionPer1M: 5.00,
    tierName: "OpenAI GPT-6 Series: Astra/Sol/Terra ($1.25 / $5.00 per 1M)",
  },
  "gemini-post-2026": {
    promptPer1M: 1.50,
    completionPer1M: 7.50,
    tierName: "Gemini Post-2026 ($1.50 / $7.50 per 1M)",
  },
  fallback: {
    promptPer1M: 0.15,
    completionPer1M: 0.60,
    tierName: "Standard Fallback Tier ($0.15 / $0.60 per 1M)",
  },
};

/**
 * Resolves the pricing tier details for a given model identifier.
 *
 * Precedence rules:
 * 1. Luna / Flash ($0.15 / $0.60) — Must precede general gpt-6 check!
 * 2. Claude 3.7 Sonnet ($3.00 / $15.00)
 * 3. OpenAI GPT-4o ($2.50 / $10.00)
 * 4. OpenAI GPT-6 Series (Astra, Sol, Terra) ($1.25 / $5.00)
 * 5. Gemini Post-2026 cutoff ($1.50 / $7.50 on or after 2027-01-01)
 * 6. Standard Fallback Tier ($0.15 / $0.60)
 */
export function getModelPricing(
  modelName: string = "",
  now: Date = new Date()
): ModelPricingDetails {
  const isPost2026 = now.getTime() >= new Date("2027-01-01T00:00:00Z").getTime();
  const normalized = (modelName || "").toLowerCase().trim();

  // 1. OpenAI GPT-6 Luna & Gemini 2.5 / 3.8 Flash Tier ($0.15 / $0.60 per 1M)
  if (
    normalized.includes("luna") ||
    normalized.includes("flash") ||
    normalized.includes("gemini-2.5") ||
    normalized.includes("gemini-3.8")
  ) {
    return MODEL_PRICING_TABLE["gpt-6-luna"];
  }

  // 2. Anthropic Claude 3.7 Sonnet Tier ($3.00 / $15.00 per 1M)
  if (normalized.includes("claude") || normalized.includes("sonnet")) {
    return MODEL_PRICING_TABLE["claude-3-7-sonnet"];
  }

  // 3. OpenAI GPT-4o Tier ($2.50 / $10.00 per 1M)
  if (normalized.includes("gpt-4o") || normalized.includes("4o")) {
    return MODEL_PRICING_TABLE["gpt-4o"];
  }

  // 4. OpenAI GPT-6 Series (Astra, Sol, Terra) ($1.25 / $5.00 per 1M)
  if (
    normalized.includes("gpt-6") ||
    normalized.includes("astra") ||
    normalized.includes("sol") ||
    normalized.includes("terra")
  ) {
    return MODEL_PRICING_TABLE["gpt-6-series"];
  }

  // 5. Post-2026 cutoff for Gemini or Standard Fallback
  if (isPost2026) {
    return MODEL_PRICING_TABLE["gemini-post-2026"];
  }

  // 6. Default Fallback Tier
  return MODEL_PRICING_TABLE["fallback"];
}

/**
 * Formats a numerical IDR amount into a localized Indonesian Rupiah currency string.
 * Example: 24600 -> "Rp 24.600"
 */
export function formatIDR(amount: number): string {
  return baseFormatIDR(amount);
}

/**
 * Full FinOps calculation result including compatibility aliases.
 */
export interface CompleteFinOpsCalculationResult extends FinOpsCalculationResult {
  costUsd: number;
  costIdr: number;
}

/**
 * Computes FinOps cost for prompt and completion tokens in USD and IDR.
 *
 * Rounding rules:
 * - USD amounts: 6 decimal places
 * - IDR amounts: integer rounded via Math.round
 * - Total tokens: sanitized integer sum
 */
export function calculateFinOpsCost(
  promptTokens: number,
  completionTokens: number,
  modelName: string = "gpt-6-luna",
  now: Date = new Date()
): CompleteFinOpsCalculationResult {
  const safePrompt = Math.max(0, Math.floor(Number.isFinite(promptTokens) ? promptTokens : 0));
  const safeCompletion = Math.max(0, Math.floor(Number.isFinite(completionTokens) ? completionTokens : 0));
  const pricing = getModelPricing(modelName, now);

  const promptCostUsd = (safePrompt / 1_000_000) * pricing.promptPer1M;
  const completionCostUsd = (safeCompletion / 1_000_000) * pricing.completionPer1M;
  const totalCostUsd = promptCostUsd + completionCostUsd;
  const totalCostIdr = totalCostUsd * USD_TO_IDR_RATE;

  const roundedIdr = Math.round(totalCostIdr);
  const formattedIdr = formatIDR(roundedIdr);
  const roundedTotalCostUsd = Number(totalCostUsd.toFixed(6));

  return {
    promptCostUsd: Number(promptCostUsd.toFixed(6)),
    completionCostUsd: Number(completionCostUsd.toFixed(6)),
    totalCostUsd: roundedTotalCostUsd,
    totalCostIdr: roundedIdr,
    formattedIdr,
    totalTokens: safePrompt + safeCompletion,
    pricingApplied: pricing,
    tier: pricing.tierName,
    // Compatibility aliases for PROJECT.md / chatApiService / ChatApiResponse
    costUsd: roundedTotalCostUsd,
    costIdr: roundedIdr,
  };
}

/**
 * Helper to aggregate FinOps token consumption across an array of messages.
 */
export function calculateSessionCost(
  messages: Partial<ChatMessage>[],
  defaultModel: string = "gpt-6-luna"
): CompleteFinOpsCalculationResult {
  let promptTokens = 0;
  let completionTokens = 0;

  for (const msg of messages) {
    if (msg.prompt_tokens) promptTokens += msg.prompt_tokens;
    if (msg.completion_tokens) completionTokens += msg.completion_tokens;
  }

  const representativeModel = messages.find((m) => m.model_name)?.model_name || defaultModel;
  return calculateFinOpsCost(promptTokens, completionTokens, representativeModel);
}

/**
 * Formats FinOps payload for UI widget display.
 */
export function formatFinOpsWidgetData(
  totalTokens: number,
  costIdr: number,
  model: string = "gpt-6-luna"
) {
  const formattedIdr = formatIDR(costIdr);
  return {
    totalTokens,
    costIdr,
    formattedIdr,
    model,
    displayText: `${totalTokens.toLocaleString("id-ID")} tokens (~${formattedIdr})`,
  };
}
