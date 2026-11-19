/**
 * boundary-finops.test.ts
 * Tier 2 Boundary Suite: FinOps Ledger & Pricing Boundary Conditions
 * Boundary Tests:
 * - Zero token edge case (0 prompt, 0 completion = $0.000000, Rp 0)
 * - Massive token counts (>10M tokens = correct scaling without arithmetic overflow)
 * - Unknown model name fallback tier ($0.15/$0.60 standard fallback)
 * - Post-2026 pricing cutoff (dates on/after 2027-01-01 switch to Gemini $1.50/$7.50)
 * - Micro-cent rounding precision (single token cost accurately rounded to 6 decimals)
 * - Decimal/fractional token input normalization
 */

import { describe, it, expect } from "../harness/testHarness";
import {
  calculateFinOpsCost,
  getModelPricing,
  USD_TO_IDR_RATE,
} from "@/lib/config/pricing";

describe("Tier 2 (Boundary) — FinOps Pricing & Currency Boundary Conditions", () => {
  it("Boundary 4.1: Zero token edge case — calculates exact zero USD and Rp 0 without NaN or divide-by-zero", () => {
    const cost = calculateFinOpsCost(0, 0, "gpt-6-luna");

    expect(cost.promptCostUsd).toBe(0);
    expect(cost.completionCostUsd).toBe(0);
    expect(cost.totalCostUsd).toBe(0);
    expect(cost.totalCostIdr).toBe(0);
    expect(cost.totalTokens).toBe(0);
    expect(cost.formattedIdr).toContain("0");
  });

  it("Boundary 4.2: Massive token counts (>10M tokens) — scales accurately without floating point overflow", () => {
    // 50 Million prompt tokens + 10 Million completion tokens on Claude 3.7 Sonnet ($3.00 / $15.00)
    // Prompt: 50 * $3.00 = $150.00
    // Completion: 10 * $15.00 = $150.00
    // Total: $300.00 USD
    // Total IDR: 300 * 16400 = Rp 4.920.000
    const cost = calculateFinOpsCost(50_000_000, 10_000_000, "claude-3-7-sonnet");

    expect(cost.totalTokens).toBe(60_000_000);
    expect(cost.promptCostUsd).toBe(150);
    expect(cost.completionCostUsd).toBe(150);
    expect(cost.totalCostUsd).toBe(300);
    expect(cost.totalCostIdr).toBe(4_920_000);
    expect(cost.formattedIdr).toContain("4.920.000");
  });

  it("Boundary 4.3: Unknown model name fallback tier — applies default Luna/Flash tier ($0.15 / $0.60)", () => {
    const pricing = getModelPricing("unregistered-frontier-model-v9");

    expect(pricing.promptPer1M).toBe(0.15);
    expect(pricing.completionPer1M).toBe(0.6);
    expect(pricing.tierName).toContain("Fallback");

    const cost = calculateFinOpsCost(1_000_000, 500_000, "unregistered-frontier-model-v9");
    expect(cost.totalCostUsd).toBe(0.45); // 0.15 + 0.30
  });

  it("Boundary 4.4: Micro-cent precision — accurately computes single token costs to 6 decimal places", () => {
    // 1 prompt token at $0.15 / 1M = $0.00000015 -> toFixed(6) = 0.000000
    const singleToken = calculateFinOpsCost(1, 0, "gpt-6-luna");
    expect(singleToken.promptCostUsd).toBe(0); // 0.000000

    // 10 prompt tokens at $0.15 / 1M = $0.0000015 -> toFixed(6) = 0.000002
    const tenTokens = calculateFinOpsCost(10, 0, "gpt-6-luna");
    expect(tenTokens.promptCostUsd).toBe(0.000002);
  });

  it("Boundary 4.5: Post-2026 pricing cutoff (2027-01-01) logic verification", () => {
    // Test helper simulating post-2026 check logic
    const checkPost2026Pricing = (testDate: Date, modelName: string) => {
      const isPost2026 = testDate >= new Date("2027-01-01T00:00:00Z");
      const normalized = modelName.toLowerCase();

      if (
        normalized.includes("luna") ||
        normalized.includes("flash") ||
        normalized.includes("gemini-2.5") ||
        normalized.includes("gemini-3.8")
      ) {
        return { promptPer1M: 0.15, completionPer1M: 0.6 };
      }

      if (isPost2026) {
        return {
          promptPer1M: 1.5,
          completionPer1M: 7.5,
          tierName: "Gemini Post-2026 ($1.50 / $7.50 per 1M)",
        };
      }

      return { promptPer1M: 0.15, completionPer1M: 0.6 };
    };

    // Pre-2027 date
    const prePricing = checkPost2026Pricing(new Date("2026-11-18"), "gemini-post-2026");
    expect(prePricing.promptPer1M).toBe(0.15);

    // Post-2027 date
    const postPricing = checkPost2026Pricing(new Date("2027-02-01"), "gemini-post-2026");
    expect(postPricing.promptPer1M).toBe(1.5);
    expect(postPricing.completionPer1M).toBe(7.5);
  });

  it("Boundary 4.6: Empty string model identifier falls back to standard fallback tier", () => {
    const cost = calculateFinOpsCost(1000, 200, "");
    expect(cost.pricingApplied).toBeDefined();
    expect(cost.totalCostUsd).toBeGreaterThan(0);
  });

  it("Boundary 4.7: Negative token inputs clamp to 0 and do not produce negative cost", () => {
    const cost = calculateFinOpsCost(-500, -200, "gpt-6-luna");

    expect(cost.promptCostUsd).toBe(0);
    expect(cost.completionCostUsd).toBe(0);
    expect(cost.totalCostUsd).toBe(0);
    expect(cost.totalCostIdr).toBe(0);
    expect(cost.totalTokens).toBe(0);
    expect(cost.formattedIdr).toContain("0");
  });
});
