/**
 * lib/mcp/BestrongMCPClient.ts
 * Production Model Context Protocol (MCP) Client over SSE with JSON-RPC 2.0,
 * dynamic endpoint discovery, request ID correlation, dual constructor signatures,
 * and 5-state lifecycle management.
 * Reference: FRONTEND_MCP_AGENT_INTEGRATION.md (lines 280-630), SCOPE.md
 */

import type {
  MCPConnectionState,
  MCPClientOptions,
  JSONRPCRequest,
  JSONRPCNotification,
  JSONRPCResponse,
  ToolCallResult,
} from "@/lib/types/mcp";
import { sanitizeToolArguments } from "./sanitizeArgs";

// Re-export types for consumer convenience
export type {
  MCPConnectionState,
  MCPClientOptions,
  JSONRPCRequest,
  JSONRPCNotification,
  JSONRPCResponse,
  ToolCallResult,
};

// Cross-environment EventSource resolver (Browser, Node.js App Router, TSX test runner)
const resolveEventSource = async (customClass?: any): Promise<any> => {
  if (customClass) {
    return customClass;
  }
  if (typeof window !== "undefined" && typeof (window as any).EventSource !== "undefined") {
    return (window as any).EventSource;
  }
  if (typeof globalThis !== "undefined" && typeof (globalThis as any).EventSource !== "undefined") {
    return (globalThis as any).EventSource;
  }
  try {
    const mod = await import("eventsource");
    return mod.default || mod;
  } catch {
    throw new Error(
      "EventSource is not available in the current environment. Please install or provide an EventSource polyfill."
    );
  }
};

export class BestrongMCPClient {
  private baseUrl: string;
  private authToken: string;
  private timeoutMs: number;
  private maxReconnectAttempts: number;
  private reconnectIntervalMs: number;
  private onStateChange?: (state: MCPConnectionState) => void;
  private onError?: (error: Error) => void;
  private customEventSourceClass?: any;

  private eventSource: any = null;
  private postMessageUrl: string | null = null;
  private state: MCPConnectionState = "DISCONNECTED";
  private requestIdCounter = 1;
  private reconnectAttempts = 0;
  private isExplicitDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;

  private pendingRequests = new Map<
    number,
    {
      resolve: (data: unknown) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();

  // Overloaded constructor supporting both options object and (baseUrl, authToken, options?)
  constructor(options: MCPClientOptions);
  constructor(baseUrl: string, authToken: string, options?: Partial<MCPClientOptions>);
  constructor(
    baseUrlOrOptions: string | MCPClientOptions,
    authToken?: string,
    options?: Partial<MCPClientOptions>
  ) {
    if (typeof baseUrlOrOptions === "string") {
      this.baseUrl = baseUrlOrOptions.replace(/\/+$/, "");
      this.authToken = authToken || "";
      this.timeoutMs = options?.timeoutMs ?? 10000;
      this.maxReconnectAttempts = options?.maxReconnectAttempts ?? 5;
      this.reconnectIntervalMs = options?.reconnectIntervalMs ?? 3000;
      this.onStateChange = options?.onStateChange;
      this.onError = options?.onError;
      this.customEventSourceClass = (options as any)?.eventSourceClass;
    } else {
      this.baseUrl = baseUrlOrOptions.baseUrl.replace(/\/+$/, "");
      this.authToken = baseUrlOrOptions.authToken;
      this.timeoutMs = baseUrlOrOptions.timeoutMs ?? 10000;
      this.maxReconnectAttempts = baseUrlOrOptions.maxReconnectAttempts ?? 5;
      this.reconnectIntervalMs = baseUrlOrOptions.reconnectIntervalMs ?? 3000;
      this.onStateChange = baseUrlOrOptions.onStateChange;
      this.onError = baseUrlOrOptions.onError;
      this.customEventSourceClass = (baseUrlOrOptions as any)?.eventSourceClass;
    }
  }

  public getState(): MCPConnectionState {
    return this.state;
  }

  public getConnectionState(): MCPConnectionState {
    return this.state;
  }

  public isConnected(): boolean {
    return this.state === "CONNECTED";
  }

  public getPostMessageUrl(): string | null {
    return this.postMessageUrl;
  }

  private setState(newState: MCPConnectionState): void {
    if (this.state !== newState) {
      this.state = newState;
      this.onStateChange?.(newState);
    }
  }

  public async connect(): Promise<void> {
    this.isExplicitDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.setState(this.reconnectAttempts > 0 ? "RECONNECTING" : "CONNECTING");

    const EventSourceClass = await resolveEventSource(this.customEventSourceClass);

    return new Promise((resolve, reject) => {
      let handshakeCompleted = false;

      if (this.eventSource) {
        try {
          this.eventSource.close();
        } catch {}
      }

      const cleanBase = this.baseUrl.replace(/\/+$/, "");
      const sseSubpath = cleanBase.endsWith("/bestrong-ai") ? "/mcp/sse" : "/bestrong-ai/mcp/sse";
      const sseUrl = new URL(`${cleanBase}${sseSubpath}`);
      sseUrl.searchParams.set("token", this.authToken);

      this.eventSource = new EventSourceClass(sseUrl.toString());

      // 1. Dynamic endpoint discovery
      this.eventSource.addEventListener("endpoint", async (event: any) => {
        try {
          const rawEndpoint = event.data;
          if (rawEndpoint.startsWith("http://") || rawEndpoint.startsWith("https://")) {
            this.postMessageUrl = rawEndpoint;
          } else {
            const cleanPath = rawEndpoint.startsWith("/") ? rawEndpoint : `/${rawEndpoint}`;
            if (cleanBase.endsWith("/bestrong-ai") && cleanPath.startsWith("/bestrong-ai/")) {
              this.postMessageUrl = `${cleanBase}${cleanPath.substring("/bestrong-ai".length)}`;
            } else {
              this.postMessageUrl = `${cleanBase}${cleanPath}`;
            }
          }

          // JSON-RPC 2.0 initialize handshake
          await this.sendRPC("initialize", {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            clientInfo: { name: "Bestrong-Frontend-Agent", version: "1.0.0" },
          });

          // JSON-RPC notifications/initialized confirmation
          await this.sendNotification("notifications/initialized", {});

          this.setState("CONNECTED");
          this.reconnectAttempts = 0;
          if (!handshakeCompleted) {
            handshakeCompleted = true;
            resolve();
          }
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          if (!handshakeCompleted) {
            handshakeCompleted = true;
            reject(error);
          }
          this.handleConnectionFailure(error);
        }
      });

      // 2. Incoming JSON-RPC SSE message parsing
      this.eventSource.addEventListener("message", (event: any) => {
        try {
          const payload: JSONRPCResponse = JSON.parse(event.data);
          const numId = typeof payload.id === "number" ? payload.id : Number(payload.id);
          if (numId && this.pendingRequests.has(numId)) {
            const { resolve: reqResolve, reject: reqReject, timer } = this.pendingRequests.get(numId)!;
            clearTimeout(timer);
            this.pendingRequests.delete(numId);

            if (payload.error) {
              reqReject(
                new Error(`MCP RPC Error [${payload.error.code}]: ${payload.error.message}`)
              );
            } else {
              reqResolve(payload.result);
            }
          }
        } catch {
          // Gracefully ignore unparseable SSE frames
        }
      });

      // 3. Transport error handling
      this.eventSource.onerror = () => {
        const error = new Error("Koneksi EventSource MCP mengalami kegagalan transmisi.");
        if (!handshakeCompleted) {
          handshakeCompleted = true;
          reject(error);
        }
        this.handleConnectionFailure(error);
      };
    });
  }

  private handleConnectionFailure(error: Error): void {
    this.onError?.(error);
    if (this.isExplicitDisconnect) return;

    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {}
      this.eventSource = null;
    }
    this.postMessageUrl = null;

    this.rejectAllPendingRequests(new Error("Koneksi MCP terputus di tengah pemrosesan."));

    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      this.setState("RECONNECTING");
      const backoff = this.reconnectIntervalMs * Math.pow(1.5, this.reconnectAttempts - 1);
      this.reconnectTimer = setTimeout(() => {
        this.connect().catch(() => {});
      }, backoff);
    } else {
      this.setState("FAILED");
      this.onError?.(new Error("Batas maksimum percobaan koneksi ulang MCP tercapai."));
    }
  }

  private rejectAllPendingRequests(error: Error): void {
    for (const [_, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timer);
      req.reject(error);
    }
    this.pendingRequests.clear();
  }

  public async sendNotification(method: string, params: Record<string, unknown>): Promise<void> {
    if (!this.postMessageUrl) {
      throw new Error("Message endpoint belum terdeteksi. Pastikan koneksi SSE telah aktif.");
    }

    const payload: JSONRPCNotification = {
      jsonrpc: "2.0",
      method,
      params,
    };

    await fetch(this.postMessageUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "BeStrong-API-Key": this.authToken,
      },
      body: JSON.stringify(payload),
    });
  }

  public sendRPC<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
    const isConnecting = this.state === "CONNECTING" || this.state === "RECONNECTING";
    if (!this.postMessageUrl || (this.state !== "CONNECTED" && !(isConnecting && method === "initialize"))) {
      return Promise.reject(new Error(`Klien MCP belum terhubung ke server (State: ${this.state})`));
    }

    const id = this.requestIdCounter++;
    const payload: JSONRPCRequest = {
      jsonrpc: "2.0",
      id,
      method,
      params,
    };

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error(`Batas waktu permintaan MCP terlampaui (${this.timeoutMs} ms) untuk method: ${method}`));
        }
      }, this.timeoutMs);

      this.pendingRequests.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      fetch(this.postMessageUrl!, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "BeStrong-API-Key": this.authToken,
        },
        body: JSON.stringify(payload),
      })
        .then((res) => {
          if (!res.ok && res.status !== 202) {
            clearTimeout(timer);
            this.pendingRequests.delete(id);
            reject(new Error(`HTTP Error saat mengirim pesan MCP: status ${res.status}`));
          }
        })
        .catch((err) => {
          clearTimeout(timer);
          this.pendingRequests.delete(id);
          reject(err);
        });
    });
  }

  public async callTool<T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown> = {}
  ): Promise<T> {
    const cleanArgs = sanitizeToolArguments(name, args);

    const rpcResult = await this.sendRPC<ToolCallResult>("tools/call", {
      name,
      arguments: cleanArgs,
    });

    if (rpcResult.isError) {
      const errorText = rpcResult.content?.find((c) => c.type === "text")?.text || "Tool execution failed";
      throw new Error(`MCP Tool Error [${name}]: ${errorText}`);
    }

    const textContent = rpcResult.content?.find((c) => c.type === "text")?.text;
    if (textContent === undefined || textContent === null) {
      throw new Error(`MCP Tool [${name}] tidak mengembalikan konten teks yang valid.`);
    }

    try {
      return JSON.parse(textContent) as T;
    } catch {
      return textContent as unknown as T;
    }
  }

  public disconnect(): void {
    this.isExplicitDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {}
      this.eventSource = null;
    }
    this.postMessageUrl = null;
    this.rejectAllPendingRequests(new Error("Koneksi MCP ditutup oleh pengguna."));
    this.setState("DISCONNECTED");
  }

  public async close(): Promise<void> {
    this.disconnect();
    return Promise.resolve();
  }
}
