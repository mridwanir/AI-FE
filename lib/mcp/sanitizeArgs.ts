/**
 * lib/mcp/sanitizeArgs.ts
 * Parameter sanitization and reconciliation for BeStrong MCP Tools.
 * Maps conceptual LLM parameters to deterministic backend Go conventions,
 * and enforces individual branch guardrails.
 * Reference: FRONTEND_MCP_AGENT_INTEGRATION.md (lines 892-935)
 */

export function sanitizeToolArguments(
  toolName: string,
  rawArgs?: Record<string, unknown>
): Record<string, unknown> {
  if (!rawArgs || typeof rawArgs !== "object") {
    return {};
  }

  const args: Record<string, any> = { ...rawArgs };

  // Normalize generic regional aliases to "all" (Provinsi Jawa Barat)
  if (args.kd_wil) {
    const rawWil = String(args.kd_wil).trim().toLowerCase();
    if (
      rawWil === "jawa barat" ||
      rawWil === "jabar" ||
      rawWil === "provinsi" ||
      rawWil === "prov" ||
      rawWil === "provinsi jawa barat" ||
      rawWil === "se-jabar" ||
      rawWil === "semua" ||
      rawWil === "total"
    ) {
      args.kd_wil = "all";
    }
  }

  if (toolName === "get_kinerja_growth") {
    if (args.period) {
      if (!args.mode) {
        const mapping: Record<string, string> = {
          daily: "harian",
          weekly: "mingguan",
          monthly: "bulanan",
          yearly: "tahunan",
          annual: "tahunan",
          annually: "tahunan",
          harian: "harian",
          mingguan: "mingguan",
          bulanan: "bulanan",
          tahunan: "tahunan",
        };
        const key = String(args.period).toLowerCase();
        args.mode = mapping[key] || "harian";
      }
      delete args.period;
    }
    if (!args.mode) {
      args.mode = "bulanan";
    }
    if (!args.date) {
      args.date =
        args.mode === "tahunan"
          ? String(new Date().getFullYear())
          : new Date().toISOString().slice(0, 10);
    }
  }

  if (toolName === "get_seasonal_forecast") {
    if (args.scenario) {
      if (!args.detail_level) {
        args.detail_level = "summary";
      }
      delete args.scenario;
    }
  }

  if (toolName === "get_spatial_ranking") {
    const kd_wil =
      args.kd_wil !== undefined && args.kd_wil !== null
        ? String(args.kd_wil).trim()
        : "";

    if (!kd_wil || kd_wil.toLowerCase() === "all") {
      throw new Error(
        "Parameter 'kd_wil' tidak boleh 'all'. Ranking spasial hanya berlaku untuk cabang individual (misal: '20100' untuk Depok)."
      );
    }
  }

  return args;
}
