/**
 * lib/services/index.ts
 * Unified Services & Domain Barrel Export for Bapenda Jabar Copilot.
 * Integrates Chat REST CRUD service, FinOps calculator, formatting utilities, and domain types.
 */

// ============================================================================
// 1. REST Chat CRUD Service & Singleton & Streaming Service
// ============================================================================
export { ChatAPIService, chatApiService } from "./chatApiService";
export type { ChatAPIServiceOptions } from "./chatApiService";
export { streamChatCompletions } from "./chatStreamService";
export type { StreamChatOptions } from "./chatStreamService";

// ============================================================================
// 2. FinOps Ledger & Pricing Calculator Engine
// ============================================================================
export {
  calculateFinOpsCost,
  calculateSessionCost,
  getModelPricing,
  USD_TO_IDR_RATE,
  MODEL_PRICING_TABLE,
  formatFinOpsWidgetData,
} from "./finopsCalculator";
export type {
  CompleteFinOpsCalculationResult,
} from "./finopsCalculator";

// ============================================================================
// 3. Formatting Utilities (Indonesian Locale & Executive Presentation)
// ============================================================================
export {
  formatIDR,
  formatNumber,
  formatDate,
  formatCompactNumber,
  formatCompactIDR,
  formatPercent,
  formatLatency,
  formatTokenCount,
} from "@/lib/utils/formatters";

// ============================================================================
// 4. Domain Types Re-exports
// ============================================================================
export type {
  ChatRole,
  ChatMessage,
  ChatSession,
  CreateSessionDTO,
  CreateMessageDTO,
  ChatApiRequest,
  ChatApiResponse,
  APIResponse,
} from "@/lib/types/chat";

export type {
  ModelPricingDetails,
  FinOpsCalculationResult,
  ModelCostBreakdown,
  ToolUsageMetric,
  LatencyPercentiles,
  BudgetHealthStatus,
  BudgetStatus,
  FinOpsStatsResponse,
} from "@/lib/types/finops";

export type {
  FormatIDROptions,
  DatePresetStyle,
  FormatDateOptions,
  FormatCompactOptions,
  FormatPercentOptions,
} from "@/lib/utils/formatters";
