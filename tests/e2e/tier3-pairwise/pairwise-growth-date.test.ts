/**
 * pairwise-growth-date.test.ts
 * Tier 3: Pairwise Combinations
 *
 * Test combination:
 * get_kinerja_growth mode ('harian') & date ('2026-11-18') sanitization
 * paired with executive narrative summary and formatting helpers.
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { TestMcpClient, sanitizeToolArguments } from "../harness/testClients";

describe("Tier 3 Pairwise: Growth Mode & Date Sanitization ↔ Executive Narrative Formatting", () => {
  let backend: MockBackendServer;
  let mcpClient: TestMcpClient;
  let serverUrl: string;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const { url } = await backend.start(0);
    serverUrl = url;
  });

  afterAll(async () => {
    if (mcpClient) mcpClient.disconnect();
    await backend.stop();
  });

  beforeEach(async () => {
    backend.resetState();
    if (mcpClient) mcpClient.disconnect();

    mcpClient = new TestMcpClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
      timeoutMs: 5000,
    });
    await mcpClient.connect();
  });

  it("sanitizes 'period: daily' to 'mode: harian' with ISO date 2026-11-18 and validates YoY growth DTO", async () => {
    const rawArgs = {
      period: "daily",
      date: "2026-11-18",
      kd_wil: "all",
    };

    // 1. Sanitasi argumen di klien sebelum dikirim ke backend Go
    const cleanArgs = sanitizeToolArguments("get_kinerja_growth", rawArgs);
    expect(cleanArgs.mode).toBe("harian");
    expect(cleanArgs.period).toBeUndefined();
    expect(cleanArgs.date).toBe("2026-11-18");

    // 2. Eksekusi tool ke Go Backend via MCP SSE
    const growthDto = await mcpClient.callTool<any>("get_kinerja_growth", cleanArgs);

    expect(growthDto).toBeDefined();
    expect(growthDto.mode).toBe("harian");
    expect(growthDto.date).toBe("2026-11-18");
    expect(growthDto.growth_yoy).toBeDefined();
    expect(growthDto.growth_yoy.kbm_volume_pct).toBe(4.82);
    expect(growthDto.growth_yoy.pkb_revenue_pct).toBe(7.15);
    expect(growthDto.growth_yoy.volume_trend).toBe("POSITIVE");
    expect(growthDto.kinerja_category).toContain("Kategori Aman");
    expect(growthDto.momentum_score).toBeGreaterThan(80);

    // 3. Verifikasi formatting narasi eksekutif
    const formattedVolumeGrowth = `+${growthDto.growth_yoy.kbm_volume_pct}%`;
    const formattedRevenueGrowth = `+${growthDto.growth_yoy.pkb_revenue_pct}%`;
    const executiveSummary =
      `Pertumbuhan YoY harian (${growthDto.date}): Volume KBM ${formattedVolumeGrowth}, ` +
      `Pokok PKB ${formattedRevenueGrowth}. Status: ${growthDto.kinerja_category} (Skor Momentum: ${growthDto.momentum_score}).`;

    expect(executiveSummary).toContain("+4.82%");
    expect(executiveSummary).toContain("+7.15%");
    expect(executiveSummary).toContain("2026-11-18");
    expect(executiveSummary).toContain("Kategori Aman");
  });

  it("sanitizes 'monthly' and 'weekly' aliases and rejects missing date parameters", async () => {
    // 1. Uji pemetaan 'monthly' -> 'bulanan'
    const monthlyRaw = { period: "monthly", date: "2026-11" };
    const monthlyClean = sanitizeToolArguments("get_kinerja_growth", monthlyRaw);
    expect(monthlyClean.mode).toBe("bulanan");
    expect(monthlyClean.period).toBeUndefined();

    const monthlyDto = await mcpClient.callTool<any>("get_kinerja_growth", monthlyClean);
    expect(monthlyDto.mode).toBe("bulanan");
    expect(monthlyDto.date).toBe("2026-11");

    // 2. Uji pemetaan 'weekly' -> 'mingguan'
    const weeklyRaw = { period: "weekly", date: "2026-11-18" };
    const weeklyClean = sanitizeToolArguments("get_kinerja_growth", weeklyRaw);
    expect(weeklyClean.mode).toBe("mingguan");

    const weeklyDto = await mcpClient.callTool<any>("get_kinerja_growth", weeklyClean);
    expect(weeklyDto.mode).toBe("mingguan");

    // 3. Verifikasi penolakan jika tanggal kosong (date missing)
    let thrownError: any = null;
    try {
      await mcpClient.callTool<any>("get_kinerja_growth", { mode: "harian", date: "" });
    } catch (err: any) {
      thrownError = err;
    }

    expect(thrownError).toBeDefined();
    expect(thrownError.message).toContain("Parameter 'date' wajib diisi");
  });
});
