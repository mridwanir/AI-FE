/**
 * lib/mcp/index.ts
 * Unified barrel export for Model Context Protocol (MCP) client, schemas, sanitizers, agentic loop, and DTO types.
 */

export { BestrongMCPClient } from "./BestrongMCPClient";
export type {
  MCPConnectionState,
  MCPClientOptions,
  JSONRPCRequest,
  JSONRPCNotification,
  JSONRPCResponse,
  ToolCallResult,
} from "./BestrongMCPClient";

export {
  BESTRONG_OPENAI_TOOLS,
  BESTRONG_ANTHROPIC_TOOLS,
} from "./toolSchemas";

export { sanitizeToolArguments } from "./sanitizeArgs";

export {
  runAgenticChatLoop,
  OPENMAUSBOT_SYSTEM_PROMPT,
  SAMSAT_SUGGESTED_TOPICS,
  KEPGUB_373_STATUS_LABELS,
  isQueryInSamsatDomain,
} from "./agenticLoop";
export type { AgenticChatResult } from "./agenticLoop";

export type {
  ExecutiveInsightDTO,
  MultiHorizonForecastDTO,
  SeasonalForecastDTO,
  KinerjaGrowthDTO,
  SpatialRankingDTO,
} from "@/lib/types/mcp";
