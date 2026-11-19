/**
 * sanitize-args.test.ts
 * Tier 1 Feature Suite: Parameter Sanitization & Reconciliation
 * Requirements:
 * - Period-to-mode mapping ('daily'/'weekly'/'monthly' to 'harian'/'mingguan'/'bulanan')
 * - Scenario-to-detail_level mapping ('conservative' -> 'summary')
 * - Preserving valid parameters without unintended alterations
 * - Case insensitivity in parameter aliases
 * - Preserving additional optional parameters (e.g. force_refresh, metadata)
 */

import { describe, it, expect } from "../harness/testHarness";
import { sanitizeToolArguments } from "../harness/clientAdapter";

describe("Tier 1 (Feature) — Parameter Sanitization & Reconciliation", () => {
  it("Test 5.1: Maps 'period: daily' to 'mode: harian' and removes 'period' key", () => {
    const rawArgs = { period: "daily", date: "2026-11-18" };
    const sanitized = sanitizeToolArguments("get_kinerja_growth", rawArgs);

    expect(sanitized.mode).toBe("harian");
    expect(sanitized.period).toBeUndefined();
    expect(sanitized.date).toBe("2026-11-18");
  });

  it("Test 5.2: Maps 'weekly' and 'monthly' aliases to 'mingguan' and 'bulanan'", () => {
    const weeklyArgs = { period: "weekly", date: "2026-11-18" };
    const sanitizedWeekly = sanitizeToolArguments("get_kinerja_growth", weeklyArgs);
    expect(sanitizedWeekly.mode).toBe("mingguan");

    const monthlyArgs = { period: "monthly", date: "2026-11" };
    const sanitizedMonthly = sanitizeToolArguments("get_kinerja_growth", monthlyArgs);
    expect(sanitizedMonthly.mode).toBe("bulanan");
  });

  it("Test 5.3: Case insensitivity — normalizes uppercase or mixed case period values", () => {
    const upperArgs = { period: "DAILY", date: "2026-11-18" };
    const sanitized = sanitizeToolArguments("get_kinerja_growth", upperArgs);
    expect(sanitized.mode).toBe("harian");

    const mixedArgs = { period: "Weekly", date: "2026-11-18" };
    const sanitizedMixed = sanitizeToolArguments("get_kinerja_growth", mixedArgs);
    expect(sanitizedMixed.mode).toBe("mingguan");
  });

  it("Test 5.4: Preserves valid Indonesian modes if already specified by LLM", () => {
    const validArgs = { mode: "bulanan", date: "2026-11" };
    const sanitized = sanitizeToolArguments("get_kinerja_growth", validArgs);

    expect(sanitized.mode).toBe("bulanan");
    expect(sanitized.date).toBe("2026-11");
  });

  it("Test 5.5: Maps 'scenario: conservative' to 'detail_level: summary' on get_seasonal_forecast", () => {
    const rawArgs = { kd_wil: "all", scenario: "conservative" };
    const sanitized = sanitizeToolArguments("get_seasonal_forecast", rawArgs);

    expect(sanitized.detail_level).toBe("summary");
    expect(sanitized.scenario).toBeUndefined();
    expect(sanitized.kd_wil).toBe("all");
  });

  it("Test 5.6: Preserves valid individual branch kd_wil and extra parameters", () => {
    const spatialArgs = {
      kd_wil: "20100",
      detail_level: "summary",
      extra_flag: true,
    };
    const sanitized = sanitizeToolArguments("get_spatial_ranking", spatialArgs);

    expect(sanitized.kd_wil).toBe("20100");
    expect(sanitized.detail_level).toBe("summary");
    expect(sanitized.extra_flag).toBe(true);
  });
});
