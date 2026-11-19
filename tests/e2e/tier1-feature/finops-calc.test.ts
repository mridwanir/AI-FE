/**
 * finops-calc.test.ts
 * Tier 1 Feature Suite: FinOps Ledger Pricing & Currency Conversion
 * Requirements:
 * - Luna / Flash pricing tier: $0.15 prompt / $0.60 completion per 1M tokens
 * - Claude 3.7 Sonnet pricing tier: $3.00 prompt / $15.00 completion per 1M tokens
 * - GPT-6 Series pricing tier: $1.25 prompt / $5.00 completion per 1M tokens
 * - Fixed USD-to-IDR conversion rate (Rp 16.400)
 * - Precision rounding: 6 decimals USD, rounded integer IDR, formatted IDR string
 * - Token summation & breakdown verification
 */

import { describe, it, expect } from "../harness/testHarness";
import {
  calculateFinOpsCost,
  getModelPricing,
  USD_TO_IDR_RATE,
} from "@/lib/config/pricing";

describe("Tier 1 (Feature) — FinOps Cost Calculation & Currency Conversion", () => {
  it("Test 7.1: USD-to-IDR exchange rate is fixed at exactly Rp 16.400", () => {
    expect(USD_TO_IDR_RATE).toBe(16400);
  });

  it("Test 7.2: Luna / Flash tier — applies $0.15 / $0.60 per 1M tokens", () => {
    // 1M prompt + 1M completion = $0.15 + $0.60 = $0.75 USD
    const pricingLuna = getModelPricing("gpt-6-luna");
    expect(pricingLuna.promptPer1M).toBe(0.15);
    expect(pricingLuna.completionPer1M).toBe(0.6);

    const pricingFlash = getModelPricing("gemini-2.5-flash");
    expect(pricingFlash.promptPer1M).toBe(0.15);
    expect(pricingFlash.completionPer1M).toBe(0.6);

    const cost = calculateFinOpsCost(1_000_000, 1_000_000, "gpt-6-luna");
    expect(cost.promptCostUsd).toBe(0.15);
    expect(cost.completionCostUsd).toBe(0.6);
    expect(cost.totalCostUsd).toBe(0.75);
    expect(cost.totalCostIdr).toBe(Math.round(0.75 * 16400)); // Rp 12.300
    expect(cost.totalTokens).toBe(2_000_000);
  });

  it("Test 7.3: Claude 3.7 Sonnet tier — applies $3.00 / $15.00 per 1M tokens", () => {
    const pricing = getModelPricing("claude-3-7-sonnet");
    expect(pricing.promptPer1M).toBe(3.0);
    expect(pricing.completionPer1M).toBe(15.0);

    // 100k prompt ($0.30) + 20k completion ($0.30) = $0.60 USD
    const cost = calculateFinOpsCost(100_000, 20_000, "claude-3-7-sonnet");
    expect(cost.promptCostUsd).toBe(0.3);
    expect(cost.completionCostUsd).toBe(0.3);
    expect(cost.totalCostUsd).toBe(0.6);
    expect(cost.totalCostIdr).toBe(Math.round(0.6 * 16400)); // Rp 9.840
  });

  it("Test 7.4: GPT-6 Series tier (Astra, Sol, Terra) — applies $1.25 / $5.00 per 1M tokens", () => {
    const pricingAstra = getModelPricing("gpt-6-astra");
    expect(pricingAstra.promptPer1M).toBe(1.25);
    expect(pricingAstra.completionPer1M).toBe(5.0);

    const pricingSol = getModelPricing("gpt-6-sol");
    expect(pricingSol.promptPer1M).toBe(1.25);
    expect(pricingSol.completionPer1M).toBe(5.0);

    // 800k prompt ($1.00) + 200k completion ($1.00) = $2.00 USD
    const cost = calculateFinOpsCost(800_000, 200_000, "gpt-6-sol");
    expect(cost.promptCostUsd).toBe(1.0);
    expect(cost.completionCostUsd).toBe(1.0);
    expect(cost.totalCostUsd).toBe(2.0);
    expect(cost.totalCostIdr).toBe(32800); // 2.0 * 16400
  });

  it("Test 7.5: Standard query typical cost breakdown (1200 prompt, 300 completion)", () => {
    const cost = calculateFinOpsCost(1200, 300, "gpt-6-luna");

    // Prompt: 1200 / 1M * 0.15 = 0.00018 USD
    // Completion: 300 / 1M * 0.60 = 0.00018 USD
    // Total USD: 0.00036 USD
    // Total IDR: 0.00036 * 16400 = 5.904 -> round 6 IDR
    expect(cost.promptCostUsd).toBe(0.00018);
    expect(cost.completionCostUsd).toBe(0.00018);
    expect(cost.totalCostUsd).toBe(0.00036);
    expect(cost.totalCostIdr).toBe(6);
    expect(cost.formattedIdr).toContain("6");
    expect(cost.totalTokens).toBe(1500);
  });

  it("Test 7.6: IDR Formatting — formats output with Indonesian locale currency string", () => {
    const cost = calculateFinOpsCost(100_000, 50_000, "gpt-6-luna");
    expect(cost.formattedIdr).toContain("Rp");
    expect(typeof cost.formattedIdr).toBe("string");
  });
});
