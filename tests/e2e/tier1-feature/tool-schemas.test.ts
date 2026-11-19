/**
 * tool-schemas.test.ts
 * Tier 1 Feature Suite: 5 Analytical MCP Tool Schemas
 * Requirements:
 * - Validation of 5 analytical tool schemas in OpenAI (function) format
 * - Validation of 5 analytical tool schemas in Anthropic (input_schema) format
 * - Required parameters enforcement for each tool
 * - Enum constraints (detail_level, horizon, mode)
 * - DTO payload size bounds (< 1.5 KB / 1536 bytes) for token efficiency
 */

import { describe, it, expect, beforeAll, afterAll } from "../harness/testHarness";
import { MockBackendServer } from "../harness/mockBackendServer";
import {
  BESTRONG_OPENAI_TOOLS,
  BESTRONG_ANTHROPIC_TOOLS,
  BestrongMCPClient,
} from "../harness/clientAdapter";

describe("Tier 1 (Feature) — 5 Analytical MCP Tool Schemas & DTO Size Bounds", () => {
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

  it("Test 4.1: OpenAI Format — provides 5 valid ChatCompletionTool definitions with descriptions", () => {
    expect(BESTRONG_OPENAI_TOOLS).toHaveLength(5);

    const toolNames = BESTRONG_OPENAI_TOOLS.map((t) => t.function.name);
    expect(toolNames).toContain("get_executive_insight");
    expect(toolNames).toContain("get_multi_horizon_forecast");
    expect(toolNames).toContain("get_seasonal_forecast");
    expect(toolNames).toContain("get_kinerja_growth");
    expect(toolNames).toContain("get_spatial_ranking");

    for (const tool of BESTRONG_OPENAI_TOOLS) {
      expect(tool.type).toBe("function");
      expect(tool.function.name).toBeTruthy();
      expect(tool.function.description).toBeTruthy();
      expect(tool.function.description!.length).toBeGreaterThan(20);
      expect(tool.function.parameters).toHaveProperty("type", "object");
    }
  });

  it("Test 4.2: Anthropic Format — provides 5 valid Tool definitions with input_schema", () => {
    expect(BESTRONG_ANTHROPIC_TOOLS).toHaveLength(5);

    const toolNames = BESTRONG_ANTHROPIC_TOOLS.map((t) => t.name);
    expect(toolNames).toContain("get_executive_insight");
    expect(toolNames).toContain("get_multi_horizon_forecast");
    expect(toolNames).toContain("get_seasonal_forecast");
    expect(toolNames).toContain("get_kinerja_growth");
    expect(toolNames).toContain("get_spatial_ranking");

    for (const tool of BESTRONG_ANTHROPIC_TOOLS) {
      expect(tool.name).toBeTruthy();
      expect(tool.description).toBeTruthy();
      expect(tool.input_schema).toHaveProperty("type", "object");
      expect(tool.input_schema.properties).toBeDefined();
    }
  });

  it("Test 4.3: Required parameters enforcement across all 5 schemas", () => {
    const getToolOpenAI = (name: string) => BESTRONG_OPENAI_TOOLS.find((t) => t.function.name === name)!;

    // Tool 1: get_executive_insight requires kd_wil
    const t1Params: any = getToolOpenAI("get_executive_insight").function.parameters;
    expect(t1Params.required).toContain("kd_wil");

    // Tool 2: get_multi_horizon_forecast requires kd_wil
    const t2Params: any = getToolOpenAI("get_multi_horizon_forecast").function.parameters;
    expect(t2Params.required).toContain("kd_wil");

    // Tool 3: get_seasonal_forecast requires kd_wil
    const t3Params: any = getToolOpenAI("get_seasonal_forecast").function.parameters;
    expect(t3Params.required).toContain("kd_wil");

    // Tool 4: get_kinerja_growth requires mode and date
    const t4Params: any = getToolOpenAI("get_kinerja_growth").function.parameters;
    expect(t4Params.required).toContain("mode");
    expect(t4Params.required).toContain("date");

    // Tool 5: get_spatial_ranking requires kd_wil
    const t5Params: any = getToolOpenAI("get_spatial_ranking").function.parameters;
    expect(t5Params.required).toContain("kd_wil");
  });

  it("Test 4.4: Enum parameter constraints — defines explicit allowed values", () => {
    const getToolOpenAI = (name: string) => BESTRONG_OPENAI_TOOLS.find((t) => t.function.name === name)!;

    // Tool 1: detail_level enum
    const t1Props: any = (getToolOpenAI("get_executive_insight").function.parameters as any).properties;
    expect(t1Props.detail_level.enum).toEqual(["summary", "full"]);

    // Tool 2: horizon enum
    const t2Props: any = (getToolOpenAI("get_multi_horizon_forecast").function.parameters as any).properties;
    expect(t2Props.horizon.enum).toEqual(["all", "tomorrow", "next_week", "month_close"]);

    // Tool 4: mode enum (Indonesian language requirement)
    const t4Props: any = (getToolOpenAI("get_kinerja_growth").function.parameters as any).properties;
    expect(t4Props.mode.enum).toEqual(["harian", "mingguan", "bulanan"]);
  });

  it("Test 4.5: DTO Size Bounds (<1.5 KB / 1536 bytes) — guarantees token-efficient summary payloads", async () => {
    const client = new BestrongMCPClient({
      baseUrl: serverUrl,
      authToken: "dev-mcp-key-12345",
    });

    await client.connect();

    // 1. get_executive_insight
    const dto1 = await client.callTool("get_executive_insight", { kd_wil: "20100", detail_level: "summary" });
    const bytes1 = Buffer.byteLength(JSON.stringify(dto1), "utf-8");
    expect(bytes1).toBeLessThan(1536);

    // 2. get_multi_horizon_forecast
    const dto2 = await client.callTool("get_multi_horizon_forecast", { kd_wil: "all", horizon: "all" });
    const bytes2 = Buffer.byteLength(JSON.stringify(dto2), "utf-8");
    expect(bytes2).toBeLessThan(1536);

    // 3. get_seasonal_forecast
    const dto3 = await client.callTool("get_seasonal_forecast", { kd_wil: "all" });
    const bytes3 = Buffer.byteLength(JSON.stringify(dto3), "utf-8");
    expect(bytes3).toBeLessThan(1536);

    // 4. get_kinerja_growth
    const dto4 = await client.callTool("get_kinerja_growth", { mode: "harian", date: "2026-11-18" });
    const bytes4 = Buffer.byteLength(JSON.stringify(dto4), "utf-8");
    expect(bytes4).toBeLessThan(1536);

    // 5. get_spatial_ranking
    const dto5 = await client.callTool("get_spatial_ranking", { kd_wil: "20100" });
    const bytes5 = Buffer.byteLength(JSON.stringify(dto5), "utf-8");
    expect(bytes5).toBeLessThan(1536);

    client.disconnect();
  });

  it("Test 4.6: Spatial ranking parameter documentation specifically warns against using 'all'", () => {
    const spatialTool = BESTRONG_OPENAI_TOOLS.find((t) => t.function.name === "get_spatial_ranking")!;
    const kdWilDesc: string = (spatialTool.function.parameters as any).properties.kd_wil.description;

    expect(kdWilDesc).toContain("Dilarang");
    expect(kdWilDesc).toContain("all");
  });
});
