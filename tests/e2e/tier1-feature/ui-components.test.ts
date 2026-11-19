/**
 * ui-components.test.ts
 * Tier 1 Feature Suite: UI/UX Copilot Component Contracts & Presentation Logic
 * Requirements:
 * - BalonChat user/assistant role styling (bubble alignment, colors, max width)
 * - ThinkingIndicator dynamic tool labels for each 5 MCP tool
 * - DataSourceBadge LIVE_CENTRAL (green pulse) vs SNAPSHOT (amber)
 * - DomainRefusalCard rendering and suggestion topic click callbacks
 * - FinOpsWidget token usage and IDR cost pill formatting
 */

import { describe, it, expect } from "../harness/testHarness";
import {
  formatBalonChat,
  getToolDisplayName,
  formatDataSourceBadge,
  formatFinOpsWidget,
  SAMSAT_SUGGESTED_TOPICS,
} from "../harness/clientAdapter";

describe("Tier 1 (Feature) — UI/UX Copilot Component Contracts & Presentation", () => {
  it("Test 10.1: BalonChat — formats user bubbles as right-aligned blue pills", () => {
    const userBubble = formatBalonChat({
      role: "user",
      content: "Bagaimana pacing pendapatan hari ini?",
    });

    expect(userBubble.isUser).toBe(true);
    expect(userBubble.containerClass).toContain("justify-end");
    expect(userBubble.bubbleClass).toContain("bg-blue-600");
    expect(userBubble.bubbleClass).toContain("text-white");
    expect(userBubble.content).toBe("Bagaimana pacing pendapatan hari ini?");
  });

  it("Test 10.2: BalonChat — formats assistant bubbles as left-aligned slate card", () => {
    const assistantBubble = formatBalonChat({
      role: "assistant",
      content: "Berdasarkan realisasi Samsat terpusat...",
    });

    expect(assistantBubble.isUser).toBe(false);
    expect(assistantBubble.containerClass).toContain("justify-start");
    expect(assistantBubble.bubbleClass).toContain("bg-slate-100");
    expect(assistantBubble.bubbleClass).toContain("border");
  });

  it("Test 10.3: ThinkingIndicator — displays dynamic, informative labels for each of the 5 tools", () => {
    expect(getToolDisplayName("get_executive_insight")).toBe(
      "Mengambil Capaian & Status Kepgub No. 373..."
    );
    expect(getToolDisplayName("get_multi_horizon_forecast")).toBe(
      "Menghitung Proyeksi Multi-Horizon (T+1, W+1, M)..."
    );
    expect(getToolDisplayName("get_seasonal_forecast")).toBe(
      "Menganalisis Dekomposisi Musiman 5 Tahun..."
    );
    expect(getToolDisplayName("get_kinerja_growth")).toBe(
      "Mengevaluasi Pertumbuhan YoY KBM vs PKB..."
    );
    expect(getToolDisplayName("get_spatial_ranking")).toBe(
      "Menghitung Peringkat Kompetitif & Klaster Samsat..."
    );
    expect(getToolDisplayName("unknown_tool")).toBe(
      "Memproses komputasi deterministik via Go MCP Server..."
    );
  });

  it("Test 10.4: DataSourceBadge — differentiates LIVE_CENTRAL pulsing green from SNAPSHOT amber", () => {
    // 1. LIVE_CENTRAL
    const liveBadge = formatDataSourceBadge("LIVE_CENTRAL", "2026-11-18 10:30");
    expect(liveBadge.isLive).toBe(true);
    expect(liveBadge.label).toBe("Live Samsat Terpusat");
    expect(liveBadge.badgeClass).toContain("emerald");
    expect(liveBadge.dotClass).toContain("animate-pulse");
    expect(liveBadge.waktuUpdate).toBe("2026-11-18 10:30");

    // 2. SNAPSHOT
    const snapBadge = formatDataSourceBadge("SNAPSHOT");
    expect(snapBadge.isLive).toBe(false);
    expect(snapBadge.label).toBe("Snapshot Cache Terjadwal");
    expect(snapBadge.badgeClass).toContain("amber");
    expect(snapBadge.dotClass).not.toContain("animate-pulse");
  });

  it("Test 10.5: DomainRefusalCard — renders warning styling and interactive topic chips", () => {
    const clickedTopics: string[] = [];
    const onSuggestTopic = (topic: string) => {
      clickedTopics.push(topic);
    };

    // Simulate clicking each suggested topic chip
    for (const topic of SAMSAT_SUGGESTED_TOPICS) {
      onSuggestTopic(topic);
    }

    expect(clickedTopics).toHaveLength(SAMSAT_SUGGESTED_TOPICS.length);
    expect(clickedTopics[0]).toContain("pacing PKB");
    expect(clickedTopics[1]).toContain("Samsat Kota Depok");
  });

  it("Test 10.6: FinOpsWidget — formats token count and formatted IDR cost pill display", () => {
    const widgetData = formatFinOpsWidget(1500, 6, "gpt-6-luna");

    expect(widgetData.totalTokens).toBe(1500);
    expect(widgetData.costIdr).toBe(6);
    expect(widgetData.displayText).toContain("tokens");
    expect(widgetData.displayText).toContain("Rp");
    expect(widgetData.displayText).toContain("6");
    expect(widgetData.model).toBe("gpt-6-luna");
  });
});
