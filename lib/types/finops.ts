/**
 * lib/types/finops.ts
 * FinOps ledger, pricing models, budget health, and cost metrics interfaces.
 * Reference: FRONTEND_MCP_AGENT_INTEGRATION.md (lines 1163-1215, 1420-1510)
 */

export interface ModelPricingDetails {
  promptPer1M: number;
  completionPer1M: number;
  tierName: string;
}

export interface FinOpsCalculationResult {
  promptCostUsd: number;
  completionCostUsd: number;
  totalCostUsd: number;
  totalCostIdr: number;
  formattedIdr: string;
  totalTokens: number;
  pricingApplied: ModelPricingDetails;
  tier?: string;
}

export interface ModelCostBreakdown {
  model_name: string;
  inferences: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  cost_idr: number;
}

export interface ToolUsageMetric {
  tool_name: string;
  call_count: number;
  avg_payload_bytes: number;
  total_tokens: number;
}

export interface LatencyPercentiles {
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
}

export type BudgetHealthStatus =
  | "NORMAL"
  | "WARNING_70"
  | "CRITICAL_85"
  | "EXCEEDED_100";

export interface BudgetStatus {
  monthly_budget_usd: number;
  spent_usd: number;
  remaining_usd: number;
  burn_rate_pct: number;
  status: BudgetHealthStatus;
}

export interface FinOpsStatsResponse {
  period: string;
  total_sessions: number;
  total_messages: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_cost_usd: number;
  total_cost_idr: number;
  exchange_rate_usd_idr: number;
  avg_latency_ms: number;
  latency_percentiles: LatencyPercentiles;
  cost_by_model: ModelCostBreakdown[];
  tool_usage_breakdown?: ToolUsageMetric[];
  budget_status?: BudgetStatus;
  generated_at?: string;
}
