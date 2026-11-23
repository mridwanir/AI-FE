/**
 * lib/config/env.ts
 * Type-safe environment variable validation and runtime client-leak guard.
 *
 * HARD GUARDRAIL: Zero API key leak! OPENAI_API_KEY must NEVER be exposed
 * to the browser or prefixed with NEXT_PUBLIC_.
 */

function assertServerSide(key: string): void {
  if (typeof window !== "undefined") {
    throw new Error(
      `[SECURITY ERROR] Attempted to access server-only environment variable "${key}" on the client!`
    );
  }
}

export interface ClientEnv {
  NEXT_PUBLIC_BESTRONG_MCP_URL: string;
  NEXT_PUBLIC_BESTRONG_MCP_POST_URL: string;
  NEXT_PUBLIC_CHAT_API_URL: string;
  NEXT_PUBLIC_CHAT_STREAM_URL?: string;
  NEXT_PUBLIC_BESTRONG_API_URL?: string;
  NEXT_PUBLIC_MCP_SSE_URL?: string;
  NEXT_PUBLIC_MCP_TOKEN?: string;
}

export interface ServerEnv {
  OPENAI_API_KEY: string;
  LLM_MODEL: string;
  BESTRONG_MCP_TOKEN: string;
  MCP_BASE_URL: string;
  BESTRONG_CHAT_COMPLETIONS_URL?: string;
  PORT: number;
}

/**
 * Validates environment variables and throws if critical security constraints are violated.
 */
export function validateEnv(): { valid: boolean; warnings: string[] } {
  const warnings: string[] = [];

  // Zero API key leak check
  if (typeof process.env.NEXT_PUBLIC_OPENAI_API_KEY !== "undefined") {
    throw new Error(
      "[FATAL SECURITY GUARDRAIL VIOLATION] NEXT_PUBLIC_OPENAI_API_KEY is detected in environment! " +
        "Remove NEXT_PUBLIC_ prefix immediately to prevent credential leaks to the browser bundle."
    );
  }

  // Server-side validations
  if (typeof window === "undefined") {
    if (!process.env.OPENAI_API_KEY) {
      warnings.push("OPENAI_API_KEY is not set. LLM completions will fail.");
    }
  }

  return {
    valid: true,
    warnings,
  };
}

export const env = {
  /**
   * Client-safe environment variables (prefixed with NEXT_PUBLIC_).
   */
  client: {
    get NEXT_PUBLIC_BESTRONG_MCP_URL(): string {
      return (
        process.env.NEXT_PUBLIC_BESTRONG_MCP_URL ||
        process.env.NEXT_PUBLIC_MCP_SSE_URL ||
        "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/mcp/sse"
      );
    },
    get NEXT_PUBLIC_BESTRONG_MCP_POST_URL(): string {
      return (
        process.env.NEXT_PUBLIC_BESTRONG_MCP_POST_URL ||
        "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/mcp/messages"
      );
    },
    get NEXT_PUBLIC_CHAT_API_URL(): string {
      return (
        process.env.NEXT_PUBLIC_CHAT_API_URL ||
        process.env.NEXT_PUBLIC_BESTRONG_API_URL ||
        "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/api/v1/chat"
      );
    },
    get NEXT_PUBLIC_CHAT_STREAM_URL(): string {
      return (
        process.env.NEXT_PUBLIC_CHAT_STREAM_URL ||
        "/api/chat"
      );
    },
    get NEXT_PUBLIC_BESTRONG_API_URL(): string {
      return (
        process.env.NEXT_PUBLIC_BESTRONG_API_URL ||
        process.env.NEXT_PUBLIC_CHAT_API_URL ||
        "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/api/v1"
      );
    },
    get NEXT_PUBLIC_MCP_SSE_URL(): string {
      return (
        process.env.NEXT_PUBLIC_MCP_SSE_URL ||
        process.env.NEXT_PUBLIC_BESTRONG_MCP_URL ||
        "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/mcp/sse"
      );
    },
    get NEXT_PUBLIC_MCP_TOKEN(): string {
      return (
        process.env.NEXT_PUBLIC_MCP_TOKEN ||
        process.env.BESTRONG_MCP_TOKEN ||
        "dev-mcp-key-12345"
      );
    },
  },

  /**
   * Server-only environment variables.
   * Throws an error immediately if called in a browser runtime.
   */
  server: {
    get OPENAI_API_KEY(): string {
      assertServerSide("OPENAI_API_KEY");
      return process.env.OPENAI_API_KEY || "";
    },
    get LLM_MODEL(): string {
      assertServerSide("LLM_MODEL");
      return process.env.LLM_MODEL || "gpt-6-luna";
    },
    get BESTRONG_MCP_TOKEN(): string {
      assertServerSide("BESTRONG_MCP_TOKEN");
      return process.env.BESTRONG_MCP_TOKEN || "dev-mcp-key-12345";
    },
    get MCP_BASE_URL(): string {
      assertServerSide("MCP_BASE_URL");
      return (
        process.env.MCP_BASE_URL ||
        "http://172.27.77.128:8084/bestrong-ai"
      );
    },
    get BESTRONG_CHAT_COMPLETIONS_URL(): string {
      assertServerSide("BESTRONG_CHAT_COMPLETIONS_URL");
      const base = (
        process.env.MCP_BASE_URL || "http://172.27.77.128:8084/bestrong-ai"
      ).replace(/\/+$/, "");
      return (
        process.env.BESTRONG_CHAT_COMPLETIONS_URL ||
        `${base}/api/v1/chat/completions`
      );
    },
    get PORT(): number {
      assertServerSide("PORT");
      return Number(process.env.PORT || 3031);
    },
  },
};

// Run validation during initialization
if (typeof process !== "undefined" && process.env) {
  validateEnv();
}
