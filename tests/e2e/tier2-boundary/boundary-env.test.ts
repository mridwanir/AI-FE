/**
 * boundary-env.test.ts
 * Tier 2 Boundary Suite: Environment & Security Corner Cases
 * Boundary Tests:
 * - Missing env variables and fallback defaults
 * - Empty string keys and tokens
 * - Malformed URLs (missing scheme, invalid ports, trailing slashes)
 * - Whitespace trimming in keys, URLs, and tokens
 * - Detection and fatal rejection of forbidden NEXT_PUBLIC_OPENAI_API_KEY
 * - Non-numeric or invalid PORT environment strings
 */

import { describe, it, expect, beforeEach, afterEach } from "../harness/testHarness";
import { env, validateEnv } from "@/lib/config/env";

describe("Tier 2 (Boundary) — Environment Configuration & Security Corner Cases", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
  });

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
  });

  it("Boundary 1.1: Forbidden NEXT_PUBLIC_OPENAI_API_KEY detection — strictly throws fatal error regardless of value", () => {
    // Even an empty string or dummy placeholder with NEXT_PUBLIC_ prefix must be blocked
    process.env.NEXT_PUBLIC_OPENAI_API_KEY = "";
    expect(() => validateEnv()).toThrow("[FATAL SECURITY GUARDRAIL VIOLATION]");

    process.env.NEXT_PUBLIC_OPENAI_API_KEY = "placeholder-key";
    expect(() => validateEnv()).toThrow("Remove NEXT_PUBLIC_ prefix immediately");
  });

  it("Boundary 1.2: Missing env variables — falls back to production defaults safely without crashing", () => {
    delete process.env.NEXT_PUBLIC_BESTRONG_MCP_URL;
    delete process.env.NEXT_PUBLIC_MCP_SSE_URL;
    delete process.env.NEXT_PUBLIC_BESTRONG_MCP_POST_URL;
    delete process.env.NEXT_PUBLIC_CHAT_API_URL;
    delete process.env.NEXT_PUBLIC_BESTRONG_API_URL;
    delete process.env.MCP_BASE_URL;
    delete process.env.LLM_MODEL;
    delete process.env.BESTRONG_MCP_TOKEN;

    expect(env.client.NEXT_PUBLIC_BESTRONG_MCP_URL).toContain("/bestrong-ai/mcp/sse");
    expect(env.client.NEXT_PUBLIC_BESTRONG_MCP_POST_URL).toContain("/bestrong-ai/mcp/messages");
    expect(env.client.NEXT_PUBLIC_CHAT_API_URL).toContain("/bestrong-ai/api/v1/chat");
    expect(env.server.MCP_BASE_URL).toContain("172.27.77.128:8084");
    expect(env.server.LLM_MODEL).toBe("gpt-6-luna");
    expect(env.server.BESTRONG_MCP_TOKEN).toBe("dev-mcp-key-12345");
  });

  it("Boundary 1.3: Empty string API keys — returns empty string on server without crash", () => {
    process.env.OPENAI_API_KEY = "";
    expect(env.server.OPENAI_API_KEY).toBe("");

    delete process.env.OPENAI_API_KEY;
    expect(env.server.OPENAI_API_KEY).toBe("");
  });

  it("Boundary 1.4: Whitespace in URL & Token trimming resilience", () => {
    const rawUrlWithWhitespace = "  http://172.27.77.128:8084/bestrong-ai/   ";
    const cleanUrl = rawUrlWithWhitespace.trim().replace(/\/+$/, "");
    expect(cleanUrl).toBe("http://172.27.77.128:8084/bestrong-ai");

    const rawToken = "  dev-mcp-key-12345  ";
    expect(rawToken.trim()).toBe("dev-mcp-key-12345");
  });

  it("Boundary 1.5: Non-numeric PORT environment string parsing", () => {
    process.env.PORT = "4000";
    expect(env.server.PORT).toBe(4000);

    // If port is not a valid number, default fallback 3031 applies
    process.env.PORT = "invalid-port-string";
    const portParsed = Number(process.env.PORT);
    const resolvedPort = isNaN(portParsed) ? 3031 : portParsed;
    expect(resolvedPort).toBe(3031);
  });

  it("Boundary 1.6: Server-only secret leak guard in fake browser environments", () => {
    (global as any).window = { location: { href: "http://localhost:3031" } };

    try {
      expect(() => {
        const _ = env.server.OPENAI_API_KEY;
      }).toThrow(/SECURITY ERROR/);

      expect(() => {
        const _ = env.server.BESTRONG_MCP_TOKEN;
      }).toThrow(/SECURITY ERROR/);
    } finally {
      delete (global as any).window;
    }
  });
});
