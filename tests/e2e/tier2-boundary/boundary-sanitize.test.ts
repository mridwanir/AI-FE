/**
 * boundary-sanitize.test.ts
 * Tier 2 Boundary Suite: Parameter Sanitization Corner Cases
 * Boundary Tests:
 * - kd_wil: "all" strict rejection in get_spatial_ranking (case-insensitive "ALL", " all ")
 * - Empty string or whitespace kd_wil
 * - Unknown period/mode values (fallback to 'harian')
 * - Unexpected extra arguments preservation
 * - Non-string kd_wil types (e.g. numeric 20100)
 * - Empty or missing arguments object
 */

import { describe, it, expect, beforeAll, afterAll } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import { sanitizeToolArguments, BestrongMCPClient } from "../harness/clientAdapter";

describe("Tier 2 (Boundary) — Parameter Sanitization Corner Cases", () => {
  let backend: MockBackendServer;
  let serverUrl: string;

  beforeAll(async () => {
    backend = new MockBackendServer("dev-mcp-key-12345");
    const { url } = await backend.start(0);
    serverUrl = url;
  });

  afterAll(async () => {
    await backend.stop();
  });

  it("Boundary 3.1: Strict rejection of kd_wil 'all' in get_spatial_ranking across case variations", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });
    await client.connect();

    const badVariations = ["all", "ALL", "All", " all ", "all ", " all", "ALL "];

    for (const val of badVariations) {
      await expect(
        client.callTool("get_spatial_ranking", { kd_wil: val })
      ).rejects.toThrow("tidak boleh 'all'");
    }

    client.disconnect();
  });

  it("Boundary 3.2: Empty string kd_wil in get_spatial_ranking triggers error", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });
    await client.connect();

    await expect(
      client.callTool("get_spatial_ranking", { kd_wil: "" })
    ).rejects.toThrow();

    client.disconnect();
  });

  it("Boundary 3.3: Unknown period values in get_kinerja_growth fallback safely to 'harian'", () => {
    const strangePeriods = ["hourly", "yearly", "custom", "quarterly", "invalid_enum"];

    for (const val of strangePeriods) {
      const sanitized = sanitizeToolArguments("get_kinerja_growth", {
        period: val,
        date: "2026-11-18",
      });
      expect(sanitized.mode).toBe("harian");
      expect(sanitized.period).toBeUndefined();
    }
  });

  it("Boundary 3.4: Non-string kd_wil type conversion resilience", () => {
    // Numeric kd_wil (e.g. 20100 instead of "20100")
    const rawArgs = { kd_wil: 20100, detail_level: "summary" };
    const sanitized = sanitizeToolArguments("get_executive_insight", rawArgs);

    expect(sanitized.kd_wil).toBe(20100);
    expect(String(sanitized.kd_wil)).toBe("20100");
  });

  it("Boundary 3.5: Unexpected extra arguments are preserved without dropping required fields", () => {
    const rawArgs = {
      period: "daily",
      date: "2026-11-18",
      extra_auth_tag: "tag-123",
      caller_uuid: "uuid-999",
      nested_metadata: { client_ip: "127.0.0.1" },
    };

    const sanitized = sanitizeToolArguments("get_kinerja_growth", rawArgs);

    expect(sanitized.mode).toBe("harian");
    expect(sanitized.period).toBeUndefined();
    expect(sanitized.date).toBe("2026-11-18");
    expect(sanitized.extra_auth_tag).toBe("tag-123");
    expect(sanitized.nested_metadata).toEqual({ client_ip: "127.0.0.1" });
  });

  it("Boundary 3.6: Empty or missing arguments object does not throw unhandled exception", () => {
    expect(() => {
      const sanitized = sanitizeToolArguments("get_executive_insight", {});
      expect(sanitized).toEqual({});
    }).not.toThrow();
  });
});
