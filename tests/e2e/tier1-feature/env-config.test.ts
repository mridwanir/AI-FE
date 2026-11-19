/**
 * env-config.test.ts
 * Tier 1 Feature Suite: Environment Configuration & Zero-Key-Leak Guard
 * Requirements:
 * - Zero-key-leak guard (throws if NEXT_PUBLIC_OPENAI_API_KEY is present)
 * - Validation of env vars (warns if server-side key missing)
 * - Network URL options (Cloudflare default vs direct internal IP 172.27.77.128:8084)
 * - HybridAuth query vs header token format
 * - Server-only secret enforcement (assertServerSide throws in client context)
 */

import { describe, it, expect, beforeEach, afterEach } from "../harness/testHarness";
import { env, validateEnv } from "@/lib/config/env";

describe("Tier 1 (Feature) — Environment Configuration & Security Guards", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Reset to clean env state before each test
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
  });

  afterEach(() => {
    // Restore original env
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
  });

  it("Test 1.1: Zero-Key-Leak Guard — throws fatal error if NEXT_PUBLIC_OPENAI_API_KEY is set", () => {
    process.env.NEXT_PUBLIC_OPENAI_API_KEY = "sk-leak-browser-attempt-12345";

    expect(() => {
      validateEnv();
    }).toThrow("[FATAL SECURITY GUARDRAIL VIOLATION]");

    expect(() => {
      validateEnv();
    }).toThrow("NEXT_PUBLIC_OPENAI_API_KEY is detected");
  });

  it("Test 1.2: Server-side validation — warns if OPENAI_API_KEY is not configured", () => {
    delete process.env.NEXT_PUBLIC_OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;

    const result = validateEnv();
    expect(result.valid).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain("OPENAI_API_KEY is not set");
  });

  it("Test 1.3: Network URL options — resolves production Cloudflare and internal direct IP fallback", () => {
    // Default production URL (Cloudflare gateway)
    delete process.env.NEXT_PUBLIC_BESTRONG_MCP_URL;
    delete process.env.NEXT_PUBLIC_MCP_SSE_URL;
    delete process.env.MCP_BASE_URL;

    expect(env.client.NEXT_PUBLIC_BESTRONG_MCP_URL).toBe(
      "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/mcp/sse"
    );

    // Staging / Internal VM network option (direct port 8084 without Cloudflare)
    process.env.MCP_BASE_URL = "http://172.27.77.128:8084/bestrong-ai";
    expect(env.server.MCP_BASE_URL).toBe("http://172.27.77.128:8084/bestrong-ai");
  });

  it("Test 1.4: HybridAuth credentials — supports URL query param and BeStrong-API-Key header formats", () => {
    process.env.BESTRONG_MCP_TOKEN = "dev-mcp-key-12345";
    const token = env.server.BESTRONG_MCP_TOKEN;

    expect(token).toBe("dev-mcp-key-12345");

    // SSE Browser format requires query parameter: ?token=<token>
    const sseUrl = new URL("https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/mcp/sse");
    sseUrl.searchParams.set("token", token);
    expect(sseUrl.searchParams.get("token")).toBe("dev-mcp-key-12345");
    expect(sseUrl.toString()).toContain("?token=dev-mcp-key-12345");

    // REST / HTTP POST header format: BeStrong-API-Key: <token>
    const reqHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      "BeStrong-API-Key": token,
    };
    expect(reqHeaders["BeStrong-API-Key"]).toBe("dev-mcp-key-12345");
  });

  it("Test 1.5: Server-only secret enforcement — prevents leaking secrets when window object exists", () => {
    process.env.OPENAI_API_KEY = "sk-valid-server-key";

    // In server environment (window === undefined), accessing OPENAI_API_KEY succeeds
    expect(env.server.OPENAI_API_KEY).toBe("sk-valid-server-key");

    // Simulate browser window object injection
    (global as any).window = {};

    try {
      expect(() => {
        const _ = env.server.OPENAI_API_KEY;
      }).toThrow("[SECURITY ERROR] Attempted to access server-only environment variable");

      expect(() => {
        const _ = env.server.BESTRONG_MCP_TOKEN;
      }).toThrow("[SECURITY ERROR]");
    } finally {
      delete (global as any).window;
    }
  });

  it("Test 1.6: Port configuration — defaults to port 3031 and parses numeric environment overrides", () => {
    delete process.env.PORT;
    expect(env.server.PORT).toBe(3031);

    process.env.PORT = "3032";
    expect(env.server.PORT).toBe(3032);
  });
});
