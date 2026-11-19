# Panduan Integrasi Frontend: BeStrong MCP Agent & FinOps Audit

> **Status Dokumen**: Definitive Production Guide (Single Source of Truth)  
> **Target Audiens**: Tim Pengembang Frontend (Next.js / React / TypeScript), Tim AI Engineer, & Tim QA  
> **Tanggal Pembaruan**: 18 November 2026  
> **Lingkup Sistem**: Asisten Chatbot AI Eksekutif Pimpinan Bapenda Jawa Barat (BE STRONG Copilot)

---

## Daftar Isi
1. [Arsitektur Eksekutif & Alur Sekuensial](#1-arsitektur-eksekutif--alur-sekuensial)
   - [1.1. Ikhtisar Sistem](#11-ikhtisar-sistem)
   - [1.2. Diagram Alur Sekuensial 3 Fase](#12-diagram-alur-sekuensial-3-fase)
   - [1.3. Arsitektur Komponen & Topologi Jaringan](#13-arsitektur-komponen--topologi-jaringan)
   - [1.4. Matriks Port & Endpoint Lingkungan Produksi](#14-matriks-port--endpoint-lingkungan-produksi)
2. [Protokol Koneksi Klien MCP (SSE & JSON-RPC 2.0)](#2-protokol-koneksi-klien-mcp-sse--json-rpc-20)
   - [2.1. Handshake SSE & Mekanisme HybridAuth](#21-handshake-sse--mekanisme-hybridauth)
   - [2.2. Penemuan Dinamis Message Endpoint (Dynamic Discovery)](#22-penemuan-dinamis-message-endpoint-dynamic-discovery)
   - [2.3. Siklus Hidup JSON-RPC 2.0 & Korelasi ID Permintaan](#23-siklus-hidup-json-rpc-20--korelasi-id-permintaan)
   - [2.4. Implementasi Penuh Klien TypeScript: `BestrongMCPClient.ts`](#24-implementasi-penuh-klien-typescript-bestrongmcpclientts)
3. [Implementasi Siklus Pemanggilan Alat Berbasis Agen (Agentic Tool Calling Loop)](#3-implementasi-siklus-pemanggilan-alat-berbasis-agen-agentic-tool-calling-loop)
   - [3.1. Skema JSON 5 Analytical MCP Tools (OpenAI & Anthropic Claude SDK)](#31-skema-json-5-analytical-mcp-tools-openai--anthropic-claude-sdk)
   - [3.2. Rekonsiliasi & Pemetaan Parameter (Parameter Mappings)](#32-rekonsiliasi--pemetaan-parameter-parameter-mappings)
   - [3.3. Kode Loop Eksekusi Agen dengan Batas Keamanan (`MAX_ITERATIONS = 5`)](#33-kode-loop-eksekusi-agen-dengan-batas-keamanan-max_iterations--5)
   - [3.4. Pengelolaan DTO Ringkas (Pruned Payload < 1.5 KB) & Eliminasi Halusinasi](#34-pengelolaan-dto-ringkas-pruned-payload--15-kb--eliminasi-halusinasi)
4. [Integrasi REST CRUD Chat & Audit FinOps](#4-integrasi-rest-crud-chat--audit-finops)
   - [4.1. Definisi Tipe & Antarmuka TypeScript](#41-definisi-tipe--antarmuka-typescript)
   - [4.2. Spesifikasi Endpoint REST CRUD Chat](#42-spesifikasi-endpoint-rest-crud-chat)
   - [4.3. Modul Kalkulasi FinOps Sisi Klien (`finopsCalculator.ts`)](#43-modul-kalkulasi-finops-sisi-klien-finopscalculatorts)
   - [4.4. Implementasi Layanan REST API Klien (`chatApiService.ts`)](#44-implementasi-layanan-rest-api-klien-chatapiservicets)
5. [Penanganan Kesalahan, Batas Waktu, & UX Cadangan](#5-penanganan-kesalahan-batas-waktu--ux-cadangan)
   - [5.1. Matriks Batas Waktu (Timeout) & Mekanisme Exponential Backoff HTTP 429](#51-matriks-batas-waktu-timeout--mekanisme-exponential-backoff-http-429)
   - [5.2. Komponen UI Penolakan Batas Domain (Layer 1 Guardrail Refusal Card)](#52-komponen-ui-penolakan-batas-domain-layer-1-guardrail-refusal-card)
   - [5.3. Indikator Status Tingkatan Sumber Data (Badge `LIVE_CENTRAL` vs `SNAPSHOT`)](#53-indikator-status-tingkatan-sumber-data-badge-live_central-vs-snapshot)
   - [5.4. Indikator Koneksi & Skeleton Loading Eksekusi Alat](#54-indikator-koneksi--skeleton-loading-eksekusi-alat)
6. [Keamanan, Kinerja, & Panduan Produksi](#6-keamanan-kinerja--panduan-produksi)
   - [6.1. Pola Next.js Backend-For-Frontend (BFF) & Pencegahan Kebocoran API Key](#61-pola-nextjs-backend-for-frontend-bff--pencegahan-kebocoran-api-key)
   - [6.2. Implementasi BFF Route Handler Lengkap (`app/api/chat/route.ts`)](#62-implementasi-bff-route-handler-lengkap-appapichatroutets)
   - [6.3. Konfigurasi Header Reverse Proxy Nginx & CORS](#63-konfigurasi-header-reverse-proxy-nginx--cors)
   - [6.4. Checklist Kesiapan Produksi (Production Readiness Checklist)](#64-checklist-kesiapan-produksi-production-readiness-checklist)

---

## 1. Arsitektur Eksekutif & Alur Sekuensial

### 1.1. Ikhtisar Sistem
Sistem Chatbot AI Eksekutif **BE STRONG** dirancang khusus untuk Pimpinan Badan Pendapatan Daerah (Bapenda) Provinsi Jawa Barat. Sistem ini menggabungkan antarmuka obrolan pintar berbasis **Next.js App Router** dengan kapabilitas pemanggilan data langsung dari **Go Fiber v2 Backend** melalui standar **Model Context Protocol (MCP)** berbasis Server-Sent Events (SSE) dan protokol JSON-RPC 2.0.

Penyajian data analitik tidak mengandalkan halusinasi model bahasa (LLM), melainkan dijalankan secara deterministik oleh 5 analytic tools pada Go Backend, yang kemudian diagregasi dan dinarasikan secara strategis oleh model frontier (OpenAI GPT-6 Luna / Claude 3.7 Sonnet / Gemini 2.5 Flash). Seluruh interaksi, penggunaan token, dan estimasi biaya operasional diaudit secara ketat dan dicatat ke dalam buku besar (**FinOps Ledger**) di database Supabase PostgreSQL.

---

### 1.2. Diagram Alur Sekuensial 3 Fase
Diagram sekuensial berikut merefleksikan 3 fase operasional menyeluruh sesuai spesifikasi kontrak resmi:

```mermaid
sequenceDiagram
    autonumber
    actor User as Pimpinan Bapenda
    participant Frontend as Frontend Chatbot (Next.js)
    participant GoREST as Backend Go (Jalur REST CRUD)
    participant GoMCP as Backend Go (Jalur MCP Tool)
    participant LLM as Model AI (GPT-6 / Claude)
    participant DB as Supabase PostgreSQL

    %% ==========================================
    %% FASE 1: INISIALISASI SESI CHAT
    %% ==========================================
    Note over Frontend,GoREST: Fase 1: Inisialisasi Sesi Chat
    Frontend->>GoREST: POST /api/v1/chat/sessions (Buat Sesi Baru)
    GoREST->>DB: INSERT into chat_sessions (id, title, user_id)
    GoREST-->>Frontend: HTTP 201 Created { session_id: "uuid-12345" }

    %% ==========================================
    %% FASE 2: INTERAKSI CHAT & PANGGILAN ALAT
    %% ==========================================
    Note over Frontend,LLM: Fase 2: Interaksi Chat & Panggilan Alat (MCP Loop)
    User->>Frontend: "Bagaimana pacing pendapatan hari ini?"
    Frontend->>GoREST: POST /api/v1/chat/sessions/uuid-12345/messages<br/>{ role: "user", content: "Bagaimana pacing pendapatan hari ini?" }
    GoREST->>DB: INSERT into chat_messages (role="user")
    GoREST-->>Frontend: HTTP 201 Created (Pesan User Tersimpan)

    Frontend->>LLM: Kirim Riwayat Pesan + 5 Definisi MCP Tools
    LLM-->>Frontend: Respons Tool Call: get_executive_insight({ kd_wil: "all", detail_level: "summary" })
    
    Frontend->>GoMCP: POST /bestrong-ai/mcp/messages?sessionId=uuid-mcp-conn<br/>JSON-RPC 2.0: tools/call (get_executive_insight)
    GoMCP-->>Frontend: SSE event: message (JSON-RPC Result: DTO < 1.5 KB)
    
    Frontend->>LLM: Teruskan Hasil Tool (role: "tool", content: "{...DTO JSON...}")
    LLM-->>Frontend: Narasi Lengkap Eksekutif + Usage: { prompt_tokens: 1200, completion_tokens: 300 }

    %% ==========================================
    %% FASE 3: PENCATATAN AUDIT FINOPS
    %% ==========================================
    Note over Frontend,GoREST: Fase 3: Pencatatan Audit FinOps
    Frontend->>GoREST: POST /api/v1/chat/sessions/uuid-12345/messages<br/>{ role: "assistant", content: "...", prompt_tokens: 1200, completion_tokens: 300, latency_ms: 840, model_name: "gpt-6-luna", tool_name: "get_executive_insight" }
    GoREST->>DB: INSERT into chat_messages & Trigger fn_sync_chat_session_tokens_and_cost
    DB-->>GoREST: Session Aggregated
    GoREST-->>Frontend: HTTP 201 Created (Audit FinOps Tersimpan)
    
    Frontend-->>User: Tampilkan Jawaban Interaktif & Metrik FinOps di UI
```

#### Rincian Operasional Tiap Fase:
1. **Fase 1 (Inisialisasi Sesi Chat)**:
   - Frontend memanggil `POST /api/v1/chat/sessions` untuk membuat sesi percakapan persisten baru.
   - Go REST mencatat metadata sesi ke Supabase tabel `chat_sessions` dan mengembalikan UUID sesi (`session_id`).
   - Frontend menginisialisasi koneksi transport SSE ke Go MCP Server secara paralel.
2. **Fase 2 (Interaksi Chat & Panggilan Alat / Agentic Tool Loop)**:
   - Pengguna mengirim pertanyaan strategis (misal: analisis capaian PKB atau ranking Samsat).
   - Frontend menyimpan prompt pengguna ke REST backend (`POST /api/v1/chat/sessions/:id/messages`).
   - Frontend meneruskan percakapan ke LLM beserta skema 5 MCP Analytical Tools.
   - LLM merespons dengan instruksi pemanggilan alat (*tool call*).
   - Frontend mengeksekusi alat ke Go MCP Server melalui endpoint pesan JSON-RPC 2.0 (`POST /bestrong-ai/mcp/messages?sessionId=...`).
   - Go MCP Server mengembalikan data deterministik dalam format ringkas (*pruned DTO* berukuran `< 1.5 KB`) melalui kanal SSE.
   - Frontend meneruskan payload DTO tersebut kembali ke LLM.
   - LLM menyusun narasi rekomendasi kebijakan eksekutif, menyertakan metadata token usage (`prompt_tokens`, `completion_tokens`).
3. **Fase 3 (Pencatatan Audit FinOps)**:
   - Frontend mengirimkan pesan asisten beserta metrik token, latensi eksekusi (`latency_ms`), nama model, dan alat yang dipanggil ke `POST /api/v1/chat/sessions/:id/messages`.
   - Go Backend menyimpan log ke tabel `chat_messages`, mengeksekusi perhitungan biaya riil berdasarkan pricing tier, dan memicu pemicu atomik Supabase (*trigger*) untuk memperbarui akumulasi token dan biaya pada `chat_sessions`.
   - Frontend merender respons akhir kepada pengguna dilengkapi *badge* sumber data (`LIVE_CENTRAL` atau `SNAPSHOT`) serta *widget* pemantauan token FinOps.

---

### 1.3. Arsitektur Komponen & Topologi Jaringan

Sistem memisahkan tanggung jawab antarmuka pengguna, server perantara (*Backend-For-Frontend*), backend analitik, dan penyedia model AI melalui batas-batas jaringan yang tegas:

```
[ Browser Klien / Pimpinan Bapenda ]
               │
               ▼ (HTTPS / WSS)
   [ Next.js App Router (BFF) ] ──────────────► [ Penyedia Model LLM ]
   ├── Client Components (UI / Chat Widget)     ├── OpenAI (GPT-6 Luna)
   └── Server Route Handlers (/api/chat)        └── Anthropic / Google Gemini
               │
               ▼ (HTTPS Internal / Nginx Reverse Proxy)
   [ Nginx Reverse Proxy Gateway ] (bestrong.bapenda.jabarprov.go.id)
   ├── /bestrong-ai/ ──► Rewrite ke Port 8084 VM Internal (/api/)
   └── (SSE Unbuffered: X-Accel-Buffering: no, Cache-Control: no-transform)
               │
               ▼
   [ Go Fiber v2 Backend (:8084) ]
   ├── Jalur REST CRUD (/api/v1/chat/*)
   └── Jalur MCP SSE Server (/bestrong-ai/mcp/sse & /bestrong-ai/mcp/messages)
         │                     │
         ▼                     ▼
   [ Supabase PostgreSQL ]    [ Core Engine BeStrong ]
   ├── chat_sessions          ├── Context Builder & 35 Wilayah Master
   ├── chat_messages          ├── 5 Deterministic Analytical MCP Tools
   └── pkb_daily_records      └── Upstream Samsat Data Gateway
```

---

### 1.4. Matriks Port & Endpoint Lingkungan Produksi

Pengembang Frontend **wajib** memahami perbedaan lingkungan dan penamaan subpath URL agar tidak keliru mengarahkan request ke server data mentah Bapenda konvensional:

| Komponen Lingkungan | Base URL / Prefix | Protokol | Catatan Teknis & Peruntukan |
| :--- | :--- | :--- | :--- |
| **Server Upstream Bapenda** | `https://bestrong.bapenda.jabarprov.go.id/bestrong-api` | HTTPS | Server REST API transaksi Samsat konvensional milik Bapenda. **TIDAK MEMILIKI FITUR MCP/AI**. Jangan ditembak oleh Chatbot. |
| **Produksi Publik (AI & MCP)** | `https://bestrong.bapenda.jabarprov.go.id/bestrong-ai` | HTTPS | Reverse proxy Nginx resmi. Me-rewrite `/bestrong-ai/` ke internal port 8084. Digunakan oleh Frontend Production. |
| **Staging / VM Internal** | `http://172.27.77.128:8084/bestrong-ai` *(atau `/api/`)* | HTTP | Akses langsung ke kontainer Docker backend di VM jaringan internal. |
| **Local Development** | `http://localhost:8082` *(atau port default 8080)* | HTTP | Lingkungan pengembangan lokal pengembang backend Go. |

#### Matriks Rute Endpoint Live di Backend Go:
- **MCP SSE Connection**: `GET /bestrong-ai/mcp/sse?token=dev-mcp-key-12345`
- **MCP JSON-RPC Messages**: `POST /bestrong-ai/mcp/messages?sessionId=<uuid>`
- **REST Buat Sesi Chat**: `POST /api/v1/chat/sessions`
- **REST Ambil Daftar Sesi**: `GET /api/v1/chat/sessions`
- **REST Simpan Pesan / Audit**: `POST /api/v1/chat/sessions/:id/messages`
- **REST Ambil Riwayat Pesan**: `GET /api/v1/chat/sessions/:id/messages`
- **REST Metrik FinOps Global**: `GET /api/v1/chat/finops/stats`

---

## 2. Protokol Koneksi Klien MCP (SSE & JSON-RPC 2.0)

### 2.1. Handshake SSE & Mekanisme HybridAuth
Spesifikasi Model Context Protocol (MCP) transport SSE menggunakan koneksi HTTP persisten satu arah dari server ke klien (*Server-Sent Events*) untuk pengiriman notifikasi dan respons, dipadukan dengan HTTP POST untuk pengiriman pesan dari klien ke server.

#### Batasan Browser `window.EventSource`:
Antarmuka standar browser `new EventSource(url)` **tidak mengizinkan** penambahan HTTP Header khusus (seperti `Authorization` atau `BeStrong-API-Key`). Oleh karena itu, backend Go mengimplementasikan `HybridAuthMiddleware`.

#### Hirarki Evaluasi Kredensial di Backend:
1. Header `BeStrong-API-Key: <token>` (Digunakan pada request HTTP POST atau klien Node.js / Server Route Handler).
2. Header `Authorization: Bearer <token>` (Standar token OAuth/JWT).
3. Query Parameter `?api_key=<token>` (Fallback browser).
4. Query Parameter `?token=<token>` (**Wajib digunakan untuk koneksi SSE Browser**).

Kunci yang diizinkan:
- **Staging / Pengujian Lokal**: `dev-mcp-key-12345` (kunci pre-authenticated bawaan backend).
- **Produksi**: Nilai resmi `BESTRONG_API_KEY` dari environment server.

---

### 2.2. Penemuan Dinamis Message Endpoint (Dynamic Discovery)
Ketika klien membuka koneksi ke `GET /bestrong-ai/mcp/sse?token=...`, Go MCP Server secara otomatis membuat sesi internal yang unik dan memancarkan event pertama bertipe `endpoint`:

```http
event: endpoint
data: /bestrong-ai/mcp/messages?sessionId=03ecb6e2-63b2-4d51-91a6-f1a27e7d5811
```

> **Aturan Wajib Klien Frontend**:
> Klien **DILARANG KERAS** mengasumsikan URL pesan bersifat statis atau membubuhkan `sessionId` buatan sendiri. Klien harus menangkap isi event `endpoint` tersebut, mengonversinya menjadi URL absolut yang valid, dan menggunakannya untuk seluruh pengiriman payload JSON-RPC POST berikutnya. Jika koneksi SSE terputus dan terhubung kembali, server akan menerbitkan `sessionId` baru, dan klien harus memperbarui target POST endpoint secara otomatis.

---

### 2.3. Siklus Hidup JSON-RPC 2.0 & Korelasi ID Permintaan

Komunikasi MCP berjalan di atas spesifikasi **JSON-RPC 2.0**:

1. **Tahap Inisialisasi Handshake (`initialize`)**:
   Klien mengirimkan payload `initialize` ke endpoint pesan:
   ```json
   {
     "jsonrpc": "2.0",
     "id": 1,
     "method": "initialize",
     "params": {
       "protocolVersion": "2024-11-05",
       "capabilities": {
         "tools": {}
       },
       "clientInfo": {
         "name": "BeStrong-NextJS-Client",
         "version": "1.0.0"
       }
     }
   }
   ```
   Server merespons melalui kanal SSE dengan event `message` berkorelasi ID `1`:
   ```json
   {
     "jsonrpc": "2.0",
     "id": 1,
     "result": {
       "protocolVersion": "2024-11-05",
       "capabilities": {
         "tools": { "listChanged": false },
         "resources": { "subscribe": false, "listChanged": false },
         "prompts": { "listChanged": false }
       },
       "serverInfo": {
         "name": "bestrong-mcp-server",
         "version": "1.5.0"
       }
     }
   }
   ```

2. **Tahap Konfirmasi (`notifications/initialized`)**:
   Klien mengirim notifikasi satu arah tanpa ID:
   ```json
   {
     "jsonrpc": "2.0",
     "method": "notifications/initialized"
   }
   ```

3. **Tahap Pemanggilan Alat (`tools/call`)**:
   Klien mengirim perintah eksekusi alat:
   ```json
   {
     "jsonrpc": "2.0",
     "id": 2,
     "method": "tools/call",
     "params": {
       "name": "get_executive_insight",
       "arguments": {
         "kd_wil": "20100",
         "detail_level": "summary"
       }
     }
   }
   ```

4. **Korelasi ID Permintaan (Request ID Correlation)**:
   Karena pesan SSE diterima secara asinkron dalam satu aliran data (*multiplexed single stream*), klien mengelola antrean `Map<number, { resolve, reject, timeoutTimer }>` berbasis `id`. Setiap event SSE `message` yang tiba dicocokkan dengan ID terkait untuk menyelesaikan *Promise*.

---

### 2.4. Implementasi Penuh Klien TypeScript: `BestrongMCPClient.ts`

Berikut adalah implementasi kelas klien produksi siap pakai yang dapat digunakan langsung di lingkungan browser maupun Node.js / Next.js Server Components:

```typescript
/**
 * BestrongMCPClient.ts
 * Klien produksi Model Context Protocol (MCP) over SSE dengan dukungan JSON-RPC 2.0,
 * auto-reconnect, dynamic endpoint binding, dan timeout handling.
 */

export type MCPConnectionState = "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "RECONNECTING";

export interface MCPClientOptions {
  baseUrl: string;
  authToken: string;
  timeoutMs?: number;
  maxReconnectAttempts?: number;
  reconnectIntervalMs?: number;
  onStateChange?: (state: MCPConnectionState) => void;
  onError?: (error: Error) => void;
}

export interface JSONRPCRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JSONRPCResponse<T = unknown> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface ToolCallResult {
  content: Array<{
    type: "text" | "image" | "resource";
    text?: string;
    [key: string]: unknown;
  }>;
  isError?: boolean;
}

export class BestrongMCPClient {
  private baseUrl: string;
  private authToken: string;
  private timeoutMs: number;
  private maxReconnectAttempts: number;
  private reconnectIntervalMs: number;
  private onStateChange?: (state: MCPConnectionState) => void;
  private onError?: (error: Error) => void;

  private eventSource: EventSource | null = null;
  private postMessageUrl: string | null = null;
  private state: MCPConnectionState = "DISCONNECTED";
  private requestIdCounter = 1;
  private reconnectAttempts = 0;
  private isExplicitDisconnect = false;

  private pendingRequests = new Map<
    number,
    {
      resolve: (data: unknown) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();

  constructor(options: MCPClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.authToken = options.authToken;
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? 5;
    this.reconnectIntervalMs = options.reconnectIntervalMs ?? 3000;
    this.onStateChange = options.onStateChange;
    this.onError = options.onError;
  }

  public getState(): MCPConnectionState {
    return this.state;
  }

  private setState(newState: MCPConnectionState): void {
    if (this.state !== newState) {
      this.state = newState;
      this.onStateChange?.(newState);
    }
  }

  /**
   * Membuka koneksi SSE dan melakukan inisialisasi handshake JSON-RPC
   */
  public async connect(): Promise<void> {
    this.isExplicitDisconnect = false;
    this.setState(this.reconnectAttempts > 0 ? "RECONNECTING" : "CONNECTING");

    return new Promise((resolve, reject) => {
      let handshakeCompleted = false;

      // Bersihkan koneksi lama jika ada
      if (this.eventSource) {
        this.eventSource.close();
      }

      // Susun URL SSE dengan HybridAuth token query parameter
      const cleanBase = this.baseUrl.replace(/\/+$/, "");
      const sseSubpath = cleanBase.endsWith("/bestrong-ai") ? "/mcp/sse" : "/bestrong-ai/mcp/sse";
      const sseUrl = new URL(`${cleanBase}${sseSubpath}`);
      sseUrl.searchParams.set("token", this.authToken);

      this.eventSource = new EventSource(sseUrl.toString());

      // 1. Tangani event dynamic endpoint
      this.eventSource.addEventListener("endpoint", async (event: MessageEvent) => {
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

          // Lakukan inisialisasi handshake JSON-RPC
          await this.sendRPC("initialize", {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            clientInfo: { name: "Bestrong-Frontend-Agent", version: "1.0.0" },
          });

          // Kirim notifikasi initialized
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

      // 2. Tangani event penerimaan pesan JSON-RPC
      this.eventSource.addEventListener("message", (event: MessageEvent) => {
        try {
          const payload: JSONRPCResponse = JSON.parse(event.data);
          if (payload.id && this.pendingRequests.has(payload.id)) {
            const { resolve: reqResolve, reject: reqReject, timer } = this.pendingRequests.get(payload.id)!;
            clearTimeout(timer);
            this.pendingRequests.delete(payload.id);

            if (payload.error) {
              reqReject(
                new Error(`MCP RPC Error [${payload.error.code}]: ${payload.error.message}`)
              );
            } else {
              reqResolve(payload.result);
            }
          }
        } catch (parseError) {
          console.error("Gagal mengurai payload SSE JSON-RPC:", parseError, event.data);
        }
      });

      // 3. Tangani kesalahan koneksi transport SSE
      this.eventSource.onerror = (evt) => {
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
      this.eventSource.close();
      this.eventSource = null;
    }
    this.postMessageUrl = null;

    // Tolak semua antrean yang tertunda
    this.rejectAllPendingRequests(new Error("Koneksi MCP terputus di tengah pemrosesan."));

    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      this.setState("RECONNECTING");
      const backoff = this.reconnectIntervalMs * Math.pow(1.5, this.reconnectAttempts - 1);
      setTimeout(() => {
        this.connect().catch((e) => console.warn("Percobaan auto-reconnect gagal:", e));
      }, backoff);
    } else {
      this.setState("DISCONNECTED");
      this.onError?.(new Error("Batas maksimum percobaan koneksi ulang MCP tercapai."));
    }
  }

  private rejectAllPendingRequests(error: Error): void {
    for (const [id, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timer);
      req.reject(error);
    }
    this.pendingRequests.clear();
  }

  /**
   * Mengirim notifikasi JSON-RPC (tanpa menunggu balasan)
   */
  public async sendNotification(method: string, params: Record<string, unknown>): Promise<void> {
    if (!this.postMessageUrl) {
      throw new Error("Message endpoint belum terdeteksi. Pastikan koneksi SSE telah aktif.");
    }

    const payload = {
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

  /**
   * Mengirim request JSON-RPC dan menunggu hasil melalui korelasi ID
   */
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
      }).then((res) => {
        if (!res.ok && res.status !== 202) {
          clearTimeout(timer);
          this.pendingRequests.delete(id);
          reject(new Error(`HTTP Error saat mengirim pesan MCP: status ${res.status}`));
        }
      }).catch((err) => {
        clearTimeout(timer);
        this.pendingRequests.delete(id);
        reject(err);
      });
    });
  }

  /**
   * Mengeksekusi alat (tool call) secara spesifik dan mengekstrak payload DTO
   */
  public async callTool<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    const rpcResult = await this.sendRPC<ToolCallResult>("tools/call", {
      name,
      arguments: args,
    });

    if (rpcResult.isError) {
      const errorText = rpcResult.content?.find((c) => c.type === "text")?.text || "Tool execution failed";
      throw new Error(`MCP Tool Error [${name}]: ${errorText}`);
    }

    const textContent = rpcResult.content?.find((c) => c.type === "text")?.text;
    if (!textContent) {
      throw new Error(`MCP Tool [${name}] tidak mengembalikan konten teks yang valid.`);
    }

    try {
      return JSON.parse(textContent) as T;
    } catch {
      return textContent as unknown as T;
    }
  }

  /**
   * Menutup koneksi SSE secara eksplisit
   */
  public disconnect(): void {
    this.isExplicitDisconnect = true;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.postMessageUrl = null;
    this.rejectAllPendingRequests(new Error("Koneksi MCP ditutup oleh pengguna."));
    this.setState("DISCONNECTED");
  }
}
```

---

## 3. Implementasi Siklus Pemanggilan Alat Berbasis Agen (Agentic Tool Calling Loop)

### 3.1. Skema JSON 5 Analytical MCP Tools (OpenAI & Anthropic Claude SDK)

Go backend BeStrong menyediakan **5 tools analitik deterministik**. Berikut adalah skema siap pakai untuk **OpenAI SDK** (`type: "function"`) dan **Anthropic SDK** (`input_schema`):

#### 1. Definisi Skema Format OpenAI SDK (`openai`)

```typescript
import type { ChatCompletionTool } from "openai/resources/chat/completions";

export const BESTRONG_OPENAI_TOOLS: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "get_executive_insight",
      description:
        "Mengambil profil capaian pendapatan PKB eksekutif, status resmi Kepgub Bapenda Jabar No. 373/HK.02.03/Renbang, estimasi akhir tahun, potensi shortfall, serta kuota operasional harian R4 dan R2.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode wilayah cabang P3D Samsat (contoh: '20100' untuk Depok, '10200' untuk Cibinong) atau 'all' untuk konsolidasi Provinsi Jawa Barat.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description: "Tingkat kedalaman data: 'summary' (<1.5 KB payload ringkas hemat token) atau 'full' (lengkap dengan performa kanal & kepatuhan). Default: 'summary'.",
          },
          force_refresh: {
            type: "boolean",
            description: "Paksa bypass cache in-memory untuk mengambil data transaksi live terbaru. Default: false.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_multi_horizon_forecast",
      description:
        "Proyeksi penerimaan kas PKB dan volume unit KBM multi-horizon (T+1 esok hari, W+1 mingguan, M penutupan bulan berjalan) beserta intraday pacing dan gap fiskal.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode wilayah cabang P3D Samsat atau 'all' untuk seluruh Provinsi Jawa Barat.",
          },
          horizon: {
            type: "string",
            enum: ["all", "tomorrow", "next_week", "month_close"],
            description: "Cakupan horizon proyeksi: 'all' (seluruh horizon), 'tomorrow' (T+1), 'next_week' (W+1), atau 'month_close' (penutupan bulan berjalan). Default: 'all'.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_seasonal_forecast",
      description:
        "Proyeksi capaian akhir tahun berbasis dekomposisi pola historis musiman 5 tahunan, rentang skenario konservatif vs moderat/optimis, dan kuota pencairan tunggakan KTMDU.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode wilayah cabang P3D Samsat atau 'all' untuk Provinsi Jawa Barat.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description: "Tingkat rincian: 'summary' (<1.5 KB) atau 'full' (termasuk kuartal historis). Default: 'summary'.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_kinerja_growth",
      description:
        "Mengukur pertumbuhan Year-over-Year (YoY) volume kendaraan (KBM) vs Pokok PKB, penentuan 5 Kategori Kinerja Bapenda Jabar, dan evaluasi momentum organik.",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["harian", "mingguan", "bulanan"],
            description: "Mode evaluasi waktu perbandingan YoY: 'harian', 'mingguan', atau 'bulanan'.",
          },
          date: {
            type: "string",
            description: "Tanggal evaluasi dalam format ISO YYYY-MM-DD (misal: '2026-11-18') atau YYYY-MM untuk mode bulanan.",
          },
          kd_wil: {
            type: "string",
            description: "Kode cabang Samsat atau 'all' untuk seluruh wilayah Jawa Barat. Default: 'all'.",
          },
        },
        required: ["mode", "date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_spatial_ranking",
      description:
        "Menghitung peringkat kompetitif cabang di 3 level hierarki (Provinsi, Korwil, Klaster), evaluasi gap terhadap rata-rata klaster, deteksi anomali industri, dan pengawasan Top 5 Blind-Spot Giants.",
      parameters: {
        type: "object",
        properties: {
          kd_wil: {
            type: "string",
            description: "Kode cabang P3D Samsat individual (contoh: '20100' untuk Depok). PERHATIAN: Dilarang menggunakan 'all' karena ranking hanya berlaku untuk cabang individual.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description: "Tingkat kedalaman: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
];
```

---

#### 2. Definisi Skema Format Anthropic Claude SDK (`@anthropic-ai/sdk`)

```typescript
import type { Tool } from "@anthropic-ai/sdk/resources/messages";

export const BESTRONG_ANTHROPIC_TOOLS: Tool[] = [
  {
    name: "get_executive_insight",
    description:
      "Mengambil profil capaian pendapatan PKB eksekutif, status resmi Kepgub Bapenda Jabar No. 373/HK.02.03/Renbang, estimasi akhir tahun, potensi shortfall, serta kuota operasional harian R4 dan R2.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode wilayah cabang P3D Samsat (contoh '20100' untuk Depok) atau 'all' untuk Provinsi Jawa Barat.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description: "Tingkat kedalaman data: 'summary' (<1.5 KB payload) atau 'full'. Default: 'summary'.",
        },
        force_refresh: {
          type: "boolean",
          description: "Bypass cache untuk mengambil data realtime. Default: false.",
        },
      },
      required: ["kd_wil"],
    },
  },
  {
    name: "get_multi_horizon_forecast",
    description:
      "Proyeksi penerimaan kas PKB dan volume unit KBM multi-horizon (T+1 esok hari, W+1 mingguan, M penutupan bulan berjalan) beserta intraday pacing dan gap fiskal.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode wilayah cabang P3D Samsat atau 'all' untuk seluruh Provinsi Jawa Barat.",
        },
        horizon: {
          type: "string",
          enum: ["all", "tomorrow", "next_week", "month_close"],
          description: "Horizon proyeksi: 'all', 'tomorrow', 'next_week', atau 'month_close'. Default: 'all'.",
        },
      },
      required: ["kd_wil"],
    },
  },
  {
    name: "get_seasonal_forecast",
    description:
      "Proyeksi capaian akhir tahun berbasis dekomposisi pola historis musiman 5 tahunan, rentang skenario konservatif vs moderat/optimis, dan kuota pencairan tunggakan KTMDU.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode wilayah cabang P3D Samsat atau 'all' untuk Provinsi Jawa Barat.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description: "Tingkat rincian: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
        },
      },
      required: ["kd_wil"],
    },
  },
  {
    name: "get_kinerja_growth",
    description:
      "Mengukur pertumbuhan Year-over-Year (YoY) volume kendaraan (KBM) vs Pokok PKB, penentuan 5 Kategori Kinerja Bapenda Jabar, dan evaluasi momentum organik.",
    input_schema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["harian", "mingguan", "bulanan"],
          description: "Mode evaluasi waktu perbandingan YoY: 'harian', 'mingguan', atau 'bulanan'.",
        },
        date: {
          type: "string",
          description: "Tanggal evaluasi dalam format ISO YYYY-MM-DD atau YYYY-MM.",
        },
        kd_wil: {
          type: "string",
          description: "Kode cabang Samsat atau 'all' untuk seluruh wilayah Jawa Barat. Default: 'all'.",
        },
      },
      required: ["mode", "date"],
    },
  },
  {
    name: "get_spatial_ranking",
    description:
      "Menghitung peringkat kompetitif cabang di 3 level hierarki (Provinsi, Korwil, Klaster), evaluasi gap terhadap rata-rata klaster, deteksi anomali industri, dan pengawasan Top 5 Blind-Spot Giants.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description: "Kode cabang P3D Samsat individual (contoh: '20100' untuk Depok). PERHATIAN: Dilarang menggunakan 'all'.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description: "Tingkat kedalaman data: 'summary' atau 'full'. Default: 'summary'.",
        },
      },
      required: ["kd_wil"],
    },
  },
];
```

---

### 3.2. Rekonsiliasi & Pemetaan Parameter (Parameter Mappings)

Dalam diskusi konsep dan implementasi backend terdapat sedikit variasi nomenklatur parameter. Frontend engineer wajib mengikuti aturan pemetaan berikut sebelum meneruskan argumen ke Go backend:

| Nama Tool | Parameter Konseptual | Parameter Aktual Backend Go | Nilai Valid / Enum | Penjelasan & Pencegahan Kesalahan Runtime |
| :--- | :--- | :--- | :--- | :--- |
| `get_kinerja_growth` | `period` (`"daily"`, `"weekly"`) | `mode` | `"harian"`, `"mingguan"`, `"bulanan"` | Backend Go menolak `period`. Klien wajib memetakan atau menggunakan `mode` dengan enum bahasa Indonesia. |
| `get_seasonal_forecast` | `scenario` (`"conservative"`) | `detail_level` | `"summary"`, `"full"` | Backend secara otomatis menghitung **kedua skenario** (konservatif DAN moderat/optimis) dalam satu DTO. Parameter inputnya adalah kedalaman data (`detail_level`). |
| `get_spatial_ranking` | `korwil`, `cluster` | `kd_wil` | Kode cabang 5 digit (misal: `"20100"`) | Klien memasukkan satu kode cabang `kd_wil`. Backend langsung menghitung posisi ranking di level Provinsi, Korwil, dan Klaster sekaligus. Penggunaan `kd_wil: "all"` akan memicu validasi error `HTTP 400`. |

#### Fungsi Sanitasi Parameter di Klien:
```typescript
export function sanitizeToolArguments(toolName: string, rawArgs: Record<string, any>): Record<string, any> {
  const args = { ...rawArgs };

  if (toolName === "get_kinerja_growth") {
    // Normalisasi 'period' menjadi 'mode'
    if (args.period && !args.mode) {
      const mapping: Record<string, string> = {
        daily: "harian",
        weekly: "mingguan",
        monthly: "bulanan",
        harian: "harian",
        mingguan: "mingguan",
        bulanan: "bulanan",
      };
      args.mode = mapping[String(args.period).toLowerCase()] || "harian";
      delete args.period;
    }
  }

  if (toolName === "get_seasonal_forecast") {
    // Tangani alias 'scenario' menjadi 'detail_level'
    if (args.scenario && !args.detail_level) {
      args.detail_level = "summary";
      delete args.scenario;
    }
  }

  return args;
}
```

---

### 3.3. Kode Loop Eksekusi Agen dengan Batas Keamanan (`MAX_ITERATIONS = 5`)

Siklus agen (*Agentic Loop*) bertugas memproses panggilan alat secara otonom hingga model AI menghasilkan jawaban akhir. Untuk mencegah pemanggilan alat yang berulang-ulang tanpa henti (*infinite loop*) akibat kesalahan instruksi atau halusinasi model, ditetapkan **batas keamanan mutlak (`MAX_ITERATIONS = 5`)**:

```typescript
import OpenAI from "openai";
import { BestrongMCPClient } from "./BestrongMCPClient";
import { BESTRONG_OPENAI_TOOLS } from "./toolSchemas";
import { sanitizeToolArguments } from "./sanitizeArgs";

export interface AgenticChatResult {
  content: string;
  toolCallsExecuted: Array<{ toolName: string; args: Record<string, unknown>; output: unknown }>;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  modelName: string;
}

export async function runAgenticChatLoop(
  userQuery: string,
  historyMessages: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string; [key: string]: any }>,
  mcpClient: BestrongMCPClient,
  openaiApiKey: string,
  modelName: string = "gpt-6-luna"
): Promise<AgenticChatResult> {
  const startTime = Date.now();
  const openai = new OpenAI({ apiKey: openaiApiKey });

  const MAX_ITERATIONS = 5;
  let iterationCount = 0;
  let accumulatedPromptTokens = 0;
  let accumulatedCompletionTokens = 0;
  const executedTools: Array<{ toolName: string; args: Record<string, unknown>; output: unknown }> = [];

  // Susun riwayat pesan percakapan
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    ...historyMessages.map((msg) => ({
      role: msg.role as any,
      content: msg.content,
      ...(msg.tool_call_id ? { tool_call_id: msg.tool_call_id } : {}),
      ...(msg.name ? { name: msg.name } : {}),
    })),
    { role: "user", content: userQuery },
  ];

  while (iterationCount < MAX_ITERATIONS) {
    iterationCount++;

    const response = await openai.chat.completions.create({
      model: modelName,
      messages,
      tools: BESTRONG_OPENAI_TOOLS,
      tool_choice: "auto",
      temperature: 0.1, // Suhu rendah untuk akurasi data fiskal
    });

    const choice = response.choices[0];
    const message = choice.message;

    // Akumulasi token FinOps
    if (response.usage) {
      accumulatedPromptTokens += response.usage.prompt_tokens;
      accumulatedCompletionTokens += response.usage.completion_tokens;
    }

    // Jika LLM tidak memanggil tool (menjawab langsung), selesaikan loop
    if (!message.tool_calls || message.tool_calls.length === 0) {
      return {
        content: message.content || "",
        toolCallsExecuted: executedTools,
        promptTokens: accumulatedPromptTokens,
        completionTokens: accumulatedCompletionTokens,
        totalTokens: accumulatedPromptTokens + accumulatedCompletionTokens,
        latencyMs: Date.now() - startTime,
        modelName,
      };
    }

    // Masukkan pesan asisten yang berisi tool_calls ke dalam riwayat
    messages.push(message);

    // Eksekusi seluruh tool call yang diminta oleh LLM (mendukung parallel tool calling)
    for (const toolCall of message.tool_calls) {
      if (toolCall.type !== "function") continue;

      const toolName = toolCall.function.name;
      const rawArgs = JSON.parse(toolCall.function.arguments || "{}");
      const cleanArgs = sanitizeToolArguments(toolName, rawArgs);

      try {
        // Eksekusi tool langsung melalui kanal SSE MCP Client
        const toolOutput = await mcpClient.callTool(toolName, cleanArgs);

        executedTools.push({
          toolName,
          args: cleanArgs,
          output: toolOutput,
        });

        // Teruskan data DTO deterministik kembali ke LLM sebagai role "tool"
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify(toolOutput),
        });
      } catch (toolError: any) {
        console.error(`Gagal mengeksekusi MCP Tool [${toolName}]:`, toolError);

        // Jika tool error, kirim pesan error sebagai output tool agar LLM dapat menyusun respons alternatif yang ramah
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify({
            error: true,
            message: toolError.message || "Eksekusi alat internal gagal.",
          }),
        });
      }
    }
  }

  throw new Error(`Siklus eksekusi agen terhenti: batas maksimum iterasi (${MAX_ITERATIONS}) terlampaui.`);
}
```

---

### 3.4. Pengelolaan DTO Ringkas (Pruned Payload < 1.5 KB) & Eliminasi Halusinasi

Salah satu keunggulan arsitektur FinOps BeStrong adalah pemangkasan muatan data (*DTO Pruning*). 

#### Mengapa Muatan Wajib Di Bawah 1.5 KB?
1. **Efisiensi Biaya Token (FinOps)**: Payload mentah database Samsat dapat mencapai puluhan kilobyte (berisi ribuan baris transaksi STS dan log pos). Jika seluruh data mentah disuntikkan ke LLM, konsumsi token dapat membengkak hingga > 15.000 tokens per panggilan ($0.10+ per pertanyaan). DTO ringkas BeStrong (`detail_level: "summary"`) dibatasi maksimal **1.5 KB** ($\approx 300\text{--}450$ tokens), menghemat biaya konteks hingga **75%**.
2. **Eliminasi Kesalahan Aritmatika**: Model bahasa kerap kali salah menghitung persen dan pembagian angka triliunan rupiah. Go backend BeStrong telah menghitung terlebih dahulu (*pre-calculated*) angka format resmi seperti `"Rp 245,00 Miliar"`, persentase realisasi `78.45%`, dan label status Kepgub No. 373 (`"Kategori Aman (Sesuai Target / On Track)"`). LLM hanya bertugas menarasikan data tanpa melakukan operasi aritmatika rentan galat.

#### Contoh Payload DTO Nyata `get_executive_insight` (< 1.5 KB):
```json
{
  "kd_wil": "20100",
  "nama_wilayah": "KOTA DEPOK",
  "klaster": "K1",
  "tanggal_data": "2026-11-18 10:30:00",
  "data_source_tier": "LIVE_CENTRAL",
  "target_tahunan_rp": 485000000000,
  "target_tahunan_formatted": "Rp 485,00 Miliar",
  "realisasi_kumulatif_rp": 380450000000,
  "realisasi_kumulatif_formatted": "Rp 380,45 Miliar",
  "persentase_capaian": 78.44,
  "status_capaian": "WARNING",
  "label_status_resmi": "Kategori Waspada (Perlu Akselerasi)",
  "estimasi_akhir_tahun_rp": 445200000000,
  "estimasi_akhir_tahun_formatted": "Rp 445,20 Miliar",
  "estimasi_akhir_tahun_persen": 91.79,
  "potensi_shortfall_rp": 39800000000,
  "potensi_shortfall_formatted": "Rp 39,80 Miliar",
  "sisa_hari_kerja": 35,
  "target_harian_minimal_rp": 2987142857,
  "target_harian_minimal_formatted": "Rp 2,99 Miliar",
  "kuota_unit_r4_per_hari": 312,
  "kuota_unit_r2_per_hari": 1450
}
```

---

## 4. Integrasi REST CRUD Chat & Audit FinOps

### 4.1. Definisi Tipe & Antarmuka TypeScript

Berikut adalah kontrak tipe data TypeScript resmi yang berkorespondensi dengan skema database Supabase PostgreSQL:

```typescript
/**
 * FinOps & Chat Session Types
 */

export type ChatRole = "user" | "assistant" | "tool" | "system";

export interface ChatSession {
  id: string; // UUID
  user_id: string;
  title: string;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  message_count: number;
  created_at: string; // ISO 8601
  updated_at: string; // ISO 8601
}

export interface ChatMessage {
  id: string; // UUID
  session_id: string; // UUID referensi ke chat_sessions
  role: ChatRole;
  content: string;
  model_name?: string;
  tool_name?: string;
  tool_payload?: Record<string, unknown> | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  latency_ms: number;
  created_at: string;
}

export interface CreateSessionDTO {
  user_id: string;
  title: string;
  metadata?: Record<string, unknown>;
}

export interface CreateMessageDTO {
  role: ChatRole;
  content: string;
  model_name?: string;
  tool_name?: string;
  tool_payload?: Record<string, unknown> | null;
  prompt_tokens?: number;
  completion_tokens?: number;
  latency_ms?: number;
}

export interface ModelCostBreakdown {
  model_name: string;
  inferences: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  cost_idr: number;
}

export interface ToolUsageMetric {
  tool_name: string;
  call_count: number;
  avg_payload_bytes: number;
  total_tokens: number;
}

export interface LatencyPercentiles {
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
}

export interface BudgetStatus {
  monthly_budget_usd: number;
  spent_usd: number;
  remaining_usd: number;
  burn_rate_pct: number;
  status: "NORMAL" | "WARNING_70" | "CRITICAL_85" | "EXCEEDED_100";
}

export interface FinOpsStatsResponse {
  period: string;
  total_sessions: number;
  total_messages: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_cost_usd: number;
  total_cost_idr: number;
  exchange_rate_usd_idr: number;
  avg_latency_ms: number;
  latency_percentiles: LatencyPercentiles;
  cost_by_model: ModelCostBreakdown[];
  tool_usage_breakdown?: ToolUsageMetric[];
  budget_status?: BudgetStatus;
  generated_at?: string;
}

/**
 * Standard Go Fiber REST Envelope
 */
export interface APIResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  error?: string;
  pagination?: {
    limit: number;
    offset: number;
    total_records: number;
  };
}
```

---

### 4.2. Spesifikasi Endpoint REST CRUD Chat

Frontend berinteraksi dengan Go REST API melalui 5 rute berikut. Seluruh endpoint REST pada backend Go Fiber membungkus muatan respons dalam struktur amplop seragam (*Standard Response Envelope*):
```json
{
  "success": true,
  "message": "Deskripsi status operasi",
  "data": { ... },
  "error": "Pesan galat jika gagal",
  "pagination": { "limit": 50, "offset": 0, "total_records": 100 }
}
```
Layanan klien `ChatAPIService` secara otomatis membuka pembungkus ini (`json.data !== undefined ? json.data : json`) sehingga pemanggil API dapat langsung mengakses data entitas tanpa perlu melakukan unwrapping manual di komponen UI.

#### 1. Buat Sesi Obrolan Baru
- **Metode & Path**: `POST /api/v1/chat/sessions`
- **Request Headers**: `Content-Type: application/json`, `BeStrong-API-Key: <token>`
- **Request Body**:
  ```json
  {
    "user_id": "pimpinan-bapenda-01",
    "title": "Evaluasi Pacing PKB Triwulan IV"
  }
  ```
- **Respons (HTTP 201 Created)**:
  ```json
  {
    "success": true,
    "message": "Sesi chat berhasil diinisialisasi",
    "data": {
      "id": "e9b7244c-3507-4e63-bbdf-809ff40c3cb2",
      "user_id": "pimpinan-bapenda-01",
      "title": "Evaluasi Pacing PKB Triwulan IV",
      "total_tokens": 0,
      "estimated_cost_usd": 0,
      "created_at": "2026-11-18T10:45:00Z"
    }
  }
  ```

#### 2. Simpan Pesan Percakapan (User atau Assistant Audit)
- **Metode & Path**: `POST /api/v1/chat/sessions/:id/messages`
- **Request Body (Pesan User)**:
  ```json
  {
    "role": "user",
    "content": "Bagaimana pacing pendapatan hari ini?"
  }
  ```
- **Request Body (Pesan Assistant + Audit FinOps)**:
  ```json
  {
    "role": "assistant",
    "content": "Berdasarkan data Samsat realtime, pacing pendapatan PKB hari ini...",
    "model_name": "gpt-6-luna",
    "tool_name": "get_executive_insight",
    "prompt_tokens": 1200,
    "completion_tokens": 300,
    "latency_ms": 840
  }
  ```
- **Respons (HTTP 201 Created)**:
  ```json
  {
    "success": true,
    "message": "Pesan chat berhasil disimpan",
    "data": {
      "id": "7ac15421-1200-47b1-91a0-3f746187b5bc",
      "session_id": "e9b7244c-3507-4e63-bbdf-809ff40c3cb2",
      "role": "assistant",
      "total_tokens": 1500,
      "estimated_cost_usd": 0.00036,
      "latency_ms": 840,
      "created_at": "2026-11-18T10:45:02Z"
    }
  }
  ```

#### 3. Ambil Riwayat Pesan Sesi
- **Metode & Path**: `GET /api/v1/chat/sessions/:id/messages?limit=50&offset=0`
- **Respons (HTTP 200 OK)**:
  ```json
  {
    "success": true,
    "message": "Riwayat pesan berhasil diambil",
    "data": [
      {
        "id": "6eb12134-9844-4af3-9711-2b02a9918712",
        "role": "user",
        "content": "Bagaimana pacing pendapatan hari ini?",
        "created_at": "2026-11-18T10:45:01Z"
      },
      {
        "id": "7ac15421-1200-47b1-91a0-3f746187b5bc",
        "role": "assistant",
        "content": "Berdasarkan data Samsat realtime, pacing pendapatan PKB hari ini...",
        "prompt_tokens": 1200,
        "completion_tokens": 300,
        "estimated_cost_usd": 0.00036,
        "latency_ms": 840,
        "created_at": "2026-11-18T10:45:02Z"
      }
    ],
    "pagination": {
      "limit": 50,
      "offset": 0,
      "total_records": 2
    }
  }
  ```

#### 4. Ambil Statistik Agregat FinOps
- **Metode & Path**: `GET /api/v1/chat/finops/stats?period=30d`
- **Respons (HTTP 200 OK)**:
  ```json
  {
    "success": true,
    "message": "Statistik FinOps berhasil diambil",
    "data": {
      "period": "30d",
      "total_sessions": 142,
      "total_messages": 890,
      "total_prompt_tokens": 1068000,
      "total_completion_tokens": 267000,
      "total_tokens": 1335000,
      "total_cost_usd": 0.3204,
      "total_cost_idr": 5255,
      "exchange_rate_usd_idr": 16400,
      "avg_latency_ms": 780,
      "latency_percentiles": {
        "p50_ms": 650,
        "p95_ms": 1150,
        "p99_ms": 1420
      },
      "cost_by_model": [
        {
          "model_name": "gpt-6-luna",
          "inferences": 750,
          "prompt_tokens": 900000,
          "completion_tokens": 225000,
          "total_tokens": 1125000,
          "cost_usd": 0.27,
          "cost_idr": 4428
        },
        {
          "model_name": "gemini-2.5-flash",
          "inferences": 140,
          "prompt_tokens": 168000,
          "completion_tokens": 42000,
          "total_tokens": 210000,
          "cost_usd": 0.0504,
          "cost_idr": 827
        }
      ],
      "tool_usage_breakdown": [
        {
          "tool_name": "get_executive_insight",
          "call_count": 310,
          "avg_payload_bytes": 809,
          "total_tokens": 248000
        }
      ],
      "budget_status": {
        "monthly_budget_usd": 150.0,
        "spent_usd": 0.3204,
        "remaining_usd": 149.6796,
        "burn_rate_pct": 0.21,
        "status": "NORMAL"
      },
      "generated_at": "2026-11-18T10:45:00Z"
    }
  }
  ```

---

### 4.3. Modul Kalkulasi FinOps Sisi Klien (`finopsCalculator.ts`)

Sistem menggunakan tarif resmi model AI yang diselaraskan dengan backend dan acuan kurs tetap **Rp 16.400 / USD**:

| Nama Model AI | Harga Input / Prompt per 1M Token | Harga Output / Completion per 1M Token | Kurs USD to IDR |
| :--- | :--- | :--- | :--- |
| **OpenAI GPT-6 Luna** | $0.15 | $0.60 | Rp 16.400 |
| **Google Gemini 2.5 / 3.8 Flash** | $0.15 | $0.60 | Rp 16.400 |
| **OpenAI GPT-6 Series (Astra/Sol/Terra)** | $1.25 | $5.00 | Rp 16.400 |
| **Anthropic Claude 3.7 Sonnet** | $3.00 | $15.00 | Rp 16.400 |
| **Google Gemini Post-2026** *(Mulai 1 Jan 2027)* | $1.50 | $7.50 | Rp 16.400 |

```typescript
/**
 * finopsCalculator.ts
 * Modul kalkulasi biaya token FinOps sisi klien sesuai tarif resmi.
 */

export const USD_TO_IDR_RATE = 16400;

export interface ModelPricingDetails {
  promptPer1M: number;
  completionPer1M: number;
  tierName: string;
}

export interface FinOpsCalculationResult {
  promptCostUsd: number;
  completionCostUsd: number;
  totalCostUsd: number;
  totalCostIdr: number;
  totalTokens: number;
  pricingApplied: ModelPricingDetails;
}

export function getModelPricing(modelName: string = ""): ModelPricingDetails {
  const isPost2026 = new Date() >= new Date("2027-01-01T00:00:00Z");
  const normalized = modelName.toLowerCase();

  // 1. OpenAI GPT-6 Luna & Gemini 2.5 / 3.8 Flash Tier ($0.15 / $0.60 per 1M)
  if (
    normalized.includes("luna") ||
    normalized.includes("flash") ||
    normalized.includes("gemini-2.5") ||
    normalized.includes("gemini-3.8")
  ) {
    return {
      promptPer1M: 0.15,
      completionPer1M: 0.60,
      tierName: "Efficiency Tier: GPT-6 Luna / Gemini Flash ($0.15 / $0.60 per 1M)",
    };
  }

  // 2. Anthropic Claude 3.7 Sonnet Tier ($3.00 / $15.00 per 1M)
  if (normalized.includes("claude") || normalized.includes("sonnet")) {
    return {
      promptPer1M: 3.00,
      completionPer1M: 15.00,
      tierName: "Anthropic Claude 3.7 Sonnet Tier ($3.00 / $15.00 per 1M)",
    };
  }

  // 3. OpenAI GPT-6 Series (Astra, Sol, Terra) ($1.25 / $5.00 per 1M)
  if (
    normalized.includes("gpt-6") ||
    normalized.includes("astra") ||
    normalized.includes("sol") ||
    normalized.includes("terra")
  ) {
    return {
      promptPer1M: 1.25,
      completionPer1M: 5.00,
      tierName: "OpenAI GPT-6 Series ($1.25 / $5.00 per 1M)",
    };
  }

  // 4. Gemini Post-2026 or Standard Fallback Tier
  return {
    promptPer1M: isPost2026 ? 1.50 : 0.15,
    completionPer1M: isPost2026 ? 7.50 : 0.60,
    tierName: isPost2026
      ? "Gemini Post-2026 ($1.50 / $7.50 per 1M)"
      : "Standard Fallback Tier ($0.15 / $0.60 per 1M)",
  };
}

export function calculateFinOpsCost(
  promptTokens: number,
  completionTokens: number,
  modelName: string = "gpt-6-luna"
): FinOpsCalculationResult {
  const pricing = getModelPricing(modelName);

  const promptCostUsd = (promptTokens / 1_000_000) * pricing.promptPer1M;
  const completionCostUsd = (completionTokens / 1_000_000) * pricing.completionPer1M;
  const totalCostUsd = promptCostUsd + completionCostUsd;
  const totalCostIdr = totalCostUsd * USD_TO_IDR_RATE;

  return {
    promptCostUsd: Number(promptCostUsd.toFixed(6)),
    completionCostUsd: Number(completionCostUsd.toFixed(6)),
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    totalCostIdr: Math.round(totalCostIdr),
    totalTokens: promptTokens + completionTokens,
    pricingApplied: pricing,
  };
}
```

---

### 4.4. Implementasi Layanan REST API Klien (`chatApiService.ts`)

```typescript
/**
 * chatApiService.ts
 * Layanan komunikasi REST CRUD Chat & FinOps ke Backend Go BeStrong.
 */

import {
  ChatSession,
  ChatMessage,
  CreateSessionDTO,
  CreateMessageDTO,
  FinOpsStatsResponse,
  APIResponse,
} from "./types";

export class ChatAPIService {
  private baseUrl: string;
  private apiKey: string;

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    // Normalisasi URL: Jika baseUrl belum berakhiran /bestrong-ai dan endpoint belum berawalan /bestrong-ai,
    // sertakan prefix /bestrong-ai untuk mencocokkan konfigurasi reverse proxy Nginx produksi
    const normalizedPath = (!this.baseUrl.endsWith("/bestrong-ai") && !cleanEndpoint.startsWith("/bestrong-ai"))
      ? `/bestrong-ai${cleanEndpoint}`
      : cleanEndpoint;

    const url = `${this.baseUrl}${normalizedPath}`;
    const headers = {
      "Content-Type": "application/json",
      "BeStrong-API-Key": this.apiKey,
      ...options.headers,
    };

    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Chat API Error [${res.status}] ${endpoint}: ${errorText}`);
    }
    const json = await res.json();
    return (json.data !== undefined ? json.data : json) as T;
  }

  // Sesi CRUD
  public async createSession(dto: CreateSessionDTO): Promise<ChatSession> {
    return this.request<ChatSession>("/api/v1/chat/sessions", {
      method: "POST",
      body: JSON.stringify(dto),
    });
  }

  public async getSessions(): Promise<ChatSession[]> {
    return this.request<ChatSession[]>("/api/v1/chat/sessions");
  }

  // Pesan CRUD & Audit FinOps
  public async saveMessage(sessionId: string, dto: CreateMessageDTO): Promise<ChatMessage> {
    return this.request<ChatMessage>(`/api/v1/chat/sessions/${sessionId}/messages`, {
      method: "POST",
      body: JSON.stringify(dto),
    });
  }

  public async getMessages(sessionId: string, limit = 50, offset = 0): Promise<ChatMessage[]> {
    return this.request<ChatMessage[]>(
      `/api/v1/chat/sessions/${sessionId}/messages?limit=${limit}&offset=${offset}`
    );
  }

  // FinOps Stats
  public async getFinOpsStats(period: "24h" | "7d" | "30d" | "all" = "30d"): Promise<FinOpsStatsResponse> {
    return this.request<FinOpsStatsResponse>(`/api/v1/chat/finops/stats?period=${period}`);
  }
}
```

---

## 5. Penanganan Kesalahan, Batas Waktu, & UX Cadangan

### 5.1. Matriks Batas Waktu (Timeout) & Mekanisme Exponential Backoff HTTP 429

Untuk memastikan pengalaman pengguna tetap mulus tanpa terjadi *hanging*, antarmuka frontend mengelola batas waktu pada setiap titik integrasi:

| Lapisan Transaksi | Nilai Batas Waktu (Timeout) | Tindakan & Respons UI Saat Terjadi Timeout |
| :--- | :--- | :--- |
| **Go MCP Tool Execution** | **10 Detik** | Abort request JSON-RPC, batalkan panggilan tool, fallback ke pesan edukatif atau panggil fallback cache snapshot data. |
| **Model LLM Streaming** | **30 Detik** | Tampilkan tombol pembatalan (*Stop Generating*), tampilkan pesan ramah: *"Model AI memerlukan waktu analisis lebih lama..."*. |
| **Koneksi SSE Keep-Alive** | **45 Detik** | Jika tidak ada ping/event dalam 45 detik, trigger auto-reconnection dengan interval backoff. |

#### Mekanisme Exponential Backoff Saat Menerima HTTP 429 (Rate Limit):
```typescript
export async function fetchWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  baseDelayMs = 1000
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error: any) {
      attempt++;
      const isRateLimited = error?.status === 429 || error?.message?.includes("429");
      if (!isRateLimited || attempt > maxRetries) {
        throw error;
      }
      // Delay = baseDelay * 2^(attempt-1) + jitter
      const jitter = Math.random() * 200;
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      console.warn(`Menerima HTTP 429 Rate Limited. Mengulang dalam ${Math.round(delay)} ms (Percobaan ${attempt}/${maxRetries})...`);
      await new Promise((res) => setTimeout(res, delay));
    }
  }
}
```

---

### 5.2. Komponen UI Penolakan Batas Domain (Layer 1 Guardrail Refusal Card)

Berdasarkan arsitektur *Multi-Layer Guardrail*, bot memiliki aturan pembatas persona ketat (*strict domain boundaries*). Pertanyaan di luar ranah perpajakan daerah (seperti resep masakan, hiburan, gosip selebriti, dan coding umum) **DITOLAK SECARA EKSPLISIT** pada Layer 1 oleh LLM tanpa memanggil tool MCP apa pun (**Zero Tool Invocation Cost**).

Berikut adalah komponen React untuk menampilkan kartu penolakan edukatif resmi tersebut:

```tsx
import React from "react";

export interface RefusalCardProps {
  onSuggestTopic?: (topic: string) => void;
}

export const DomainRefusalCard: React.FC<RefusalCardProps> = ({ onSuggestTopic }) => {
  const suggestedTopics = [
    "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?",
    "Cek ranking dan anomali Samsat Kota Depok",
    "Berapa proyeksi penerimaan kas PKB T+1 esok hari?",
    "Lihat estimasi shortfall dan kuota harian R4 Cibinong",
  ];

  return (
    <div className="my-3 rounded-xl border border-amber-300 bg-amber-50/80 p-4 shadow-sm">
      <div className="flex items-start space-x-3">
        <div className="mt-0.5 flex-shrink-0 text-amber-600">
          <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
              clipRule="evenodd"
            />
          </svg>
        </div>
        <div className="flex-1">
          <h4 className="text-sm font-semibold text-amber-900">
            Batasan Domain Mandat Kedinasan
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-amber-800">
            Mohon maaf, saya adalah Asisten Khusus Sistem Pendukung Keputusan Eksekutif
            Bapenda Jawa Barat (<strong>BE STRONG</strong>). Tugas saya terbatas secara eksklusif
            pada analisis kinerja, target realisasi, kepatuhan, dan proyeksi Pajak Kendaraan
            Bermotor (PKB) Jawa Barat.
          </p>
          <p className="mt-2 text-xs text-amber-700">
            Pertanyaan seputar topik umum (kuliner, hiburan, pemrograman umum) tidak dapat
            dilayani demi menjaga efisiensi operasional dan marwah kedinasan.
          </p>

          <div className="mt-3">
            <span className="text-[11px] font-medium uppercase tracking-wider text-amber-900">
              Rekomendasi Topik Analisis:
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {suggestedTopics.map((topic, idx) => (
                <button
                  key={idx}
                  onClick={() => onSuggestTopic?.(topic)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-left text-xs text-amber-900 transition hover:bg-amber-100"
                >
                  💡 {topic}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
```

---

### 5.3. Indikator Status Tingkatan Sumber Data (Badge `LIVE_CENTRAL` vs `SNAPSHOT`)

DTO analitik selalu mengembalikan metadata `data_source_tier`. Antarmuka frontend wajib menampilkan lencana visual agar Pimpinan mengetahui apakah angka yang tersaji berasal dari penarikan basis data terpusat seketika (*realtime*) atau cadangan snapshot berkala:

```tsx
import React from "react";

export interface DataSourceBadgeProps {
  tier: "LIVE_CENTRAL" | "SNAPSHOT" | string;
  waktuUpdate?: string;
}

export const DataSourceBadge: React.FC<DataSourceBadgeProps> = ({ tier, waktuUpdate }) => {
  const isLive = tier === "LIVE_CENTRAL";

  return (
    <div
      className={`inline-flex items-center space-x-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border ${
        isLive
          ? "bg-emerald-50 text-emerald-700 border-emerald-300"
          : "bg-amber-50 text-amber-700 border-amber-300"
      }`}
    >
      <span
        className={`h-2 w-2 rounded-full ${
          isLive ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
        }`}
      />
      <span>
        {isLive ? "Live Samsat Terpusat" : "Snapshot Cache Terjadwal"}
      </span>
      {waktuUpdate && (
        <span className="text-[10px] opacity-75">({waktuUpdate})</span>
      )}
    </div>
  );
};
```

---

### 5.4. Indikator Koneksi & Skeleton Loading Eksekusi Alat

Saat agen sedang mengeksekusi alat ke Go backend, frontend menampilkan indikator animasi transparan agar pengguna mengetahui bahwa sistem sedang bekerja:

```tsx
import React from "react";

export interface ToolExecutionSkeletonProps {
  toolName?: string;
}

export const ToolExecutionSkeleton: React.FC<ToolExecutionSkeletonProps> = ({ toolName }) => {
  const getToolDisplayName = (name?: string) => {
    switch (name) {
      case "get_executive_insight":
        return "Mengambil Capaian & Status Kepgub No. 373...";
      case "get_multi_horizon_forecast":
        return "Menghitung Proyeksi Multi-Horizon (T+1, W+1, M)...";
      case "get_seasonal_forecast":
        return "Menganalisis Dekomposisi Musiman 5 Tahun...";
      case "get_kinerja_growth":
        return "Mengevaluasi Pertumbuhan YoY KBM vs PKB...";
      case "get_spatial_ranking":
        return "Menghitung Peringkat Kompetitif & Klaster Samsat...";
      default:
        return "Memproses komputasi deterministik via Go MCP Server...";
    }
  };

  return (
    <div className="my-2 flex items-center space-x-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-blue-900">
      <div className="flex h-5 w-5 items-center justify-center">
        <svg
          className="h-5 w-5 animate-spin text-blue-600"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v8H4z"
          />
        </svg>
      </div>
      <div className="flex-1">
        <p className="text-xs font-semibold">{getToolDisplayName(toolName)}</p>
        <p className="text-[11px] text-blue-700">
          Koneksi SSE Aktif: Menarik angka eksak deterministik bebas halusinasi.
        </p>
      </div>
    </div>
  );
};
```

---

## 6. Keamanan, Kinerja, & Panduan Produksi

### 6.1. Pola Next.js Backend-For-Frontend (BFF) & Pencegahan Kebocoran API Key

#### Bahaya Mengekspos API Key di Klien Browser:
Jika variabel lingkungan seperti `OPENAI_API_KEY` atau token backend Go `dev-mcp-key-12345` / `BESTRONG_API_KEY` dimasukkan ke dalam kode browser (`NEXT_PUBLIC_*`), pihak tidak bertanggung jawab dapat mengekstrak kredensial tersebut dari JavaScript bundle browser. Hal ini dapat menimbulkan pencurian kuota token AI dan akses tidak sah ke data pajak Samsat.

#### Solusi Arsitektur BFF:
Klien browser hanya berkomunikasi dengan Route Handler Next.js internal (`/api/chat`). Route Handler tersebut berjalan di sisi server (*Node.js runtime*), menyimpan seluruh rahasia secara aman di variabel lingkungan server tanpa prefix `NEXT_PUBLIC_`, dan bertindak sebagai orkestrator yang menghubungkan Go MCP Server dan OpenAI/Claude.

---

### 6.2. Implementasi BFF Route Handler Lengkap (`app/api/chat/route.ts`)

Berikut adalah kode produksi lengkap Next.js App Router API Route Handler yang mengimplementasikan BFF dan streaming respons:

```typescript
/**
 * app/api/chat/route.ts
 * Next.js App Router BFF Route Handler untuk BE STRONG Copilot.
 */

import { NextRequest, NextResponse } from "next/server";
import { BestrongMCPClient } from "@/lib/mcp/BestrongMCPClient";
import { runAgenticChatLoop } from "@/lib/mcp/agenticLoop";
import { ChatAPIService } from "@/lib/api/chatApiService";
import { calculateFinOpsCost } from "@/lib/finops/finopsCalculator";

export const runtime = "nodejs";
export const maxDuration = 60; // Timeout Next.js Serverless 60 detik

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { sessionId, query, history = [], userId = "default-user" } = body;

    if (!query || typeof query !== "string") {
      return NextResponse.json({ error: "Parameter 'query' wajib diisi." }, { status: 400 });
    }

    // Ambil kredensial dari environment server (Aman dari browser bundle)
    const MCP_BASE_URL = process.env.MCP_BASE_URL || "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai";
    const MCP_AUTH_TOKEN = process.env.MCP_AUTH_TOKEN || "dev-mcp-key-12345";
    const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
    const MODEL_NAME = process.env.AI_MODEL_NAME || "gpt-6-luna";

    const chatApi = new ChatAPIService(MCP_BASE_URL, MCP_AUTH_TOKEN);

    // 1. Pastikan Sesi Ada atau Buat Sesi Baru
    let activeSessionId = sessionId;
    if (!activeSessionId) {
      const newSession = await chatApi.createSession({
        user_id: userId,
        title: query.slice(0, 50) + (query.length > 50 ? "..." : ""),
      });
      activeSessionId = newSession.id;
    }

    // 2. Simpan Pesan Pengguna ke Supabase (REST CRUD)
    await chatApi.saveMessage(activeSessionId, {
      role: "user",
      content: query,
    });

    // 3. Hubungkan Klien MCP
    const mcpClient = new BestrongMCPClient({
      baseUrl: MCP_BASE_URL,
      authToken: MCP_AUTH_TOKEN,
      timeoutMs: 12000,
    });
    await mcpClient.connect();

    try {
      // 4. Jalankan Siklus Agen (Agentic Loop)
      const agentResult = await runAgenticChatLoop(
        query,
        history,
        mcpClient,
        OPENAI_API_KEY,
        MODEL_NAME
      );

      // 5. Hitung Estimasi Biaya FinOps
      const finops = calculateFinOpsCost(
        agentResult.promptTokens,
        agentResult.completionTokens,
        agentResult.modelName
      );

      // 6. Simpan Pesan Asisten & Audit FinOps ke Supabase
      const primaryTool = agentResult.toolCallsExecuted[0]?.toolName;
      await chatApi.saveMessage(activeSessionId, {
        role: "assistant",
        content: agentResult.content,
        model_name: agentResult.modelName,
        tool_name: primaryTool,
        prompt_tokens: agentResult.promptTokens,
        completion_tokens: agentResult.completionTokens,
        latency_ms: agentResult.latencyMs,
      });

      // 7. Kembalikan Respons Lengkap ke Browser
      return NextResponse.json({
        sessionId: activeSessionId,
        content: agentResult.content,
        toolCalls: agentResult.toolCallsExecuted,
        finops: {
          promptTokens: agentResult.promptTokens,
          completionTokens: agentResult.completionTokens,
          totalTokens: agentResult.totalTokens,
          costUsd: finops.totalCostUsd,
          costIdr: finops.totalCostIdr,
          pricingTier: finops.pricingApplied.tierName,
        },
        latencyMs: agentResult.latencyMs,
      });
    } finally {
      mcpClient.disconnect();
    }
  } catch (error: any) {
    console.error("Kesalahan pada BFF /api/chat:", error);
    return NextResponse.json(
      {
        error: true,
        message: error.message || "Terjadi kesalahan internal pada pemrosesan AI Copilot.",
      },
      { status: 500 }
    );
  }
}
```

---

### 6.3. Konfigurasi Header Reverse Proxy Nginx & CORS

Pada server produksi Bapenda, Nginx bertindak sebagai gerbang terdepan (*reverse proxy gateway*). Konfigurasi berikut **diselaraskan 100% dengan Blueprint Backend** dan **wajib diterapkan** pada blok server Nginx agar aliran SSE tidak tertahan (*unbuffered*), koneksi SSE berdurasi panjang (3600s) tidak terputus, dan pemetaan rute URL `/bestrong-ai/api/...` tidak menimbulkan masalah *double-prefix* `/api/api/`:

```nginx
# ==============================================================================
# Konfigurasi Reverse Proxy Nginx Server Produksi Bapenda Jawa Barat
# Upstream internal: Backend Go Fiber BeStrong (Port 8084)
# ==============================================================================

upstream bestrong_backend_upstream {
    server 127.0.0.1:8084 max_fails=3 fail_timeout=10s;
    keepalive 32;
}

# ------------------------------------------------------------------------------
# 1. RUTE KHUSUS MCP SERVER-SENT EVENTS (SSE) STREAMING
# Endpoint: /bestrong-ai/mcp/sse
# ------------------------------------------------------------------------------
location /bestrong-ai/mcp/sse {
    # Normalisasi rewrite URL publik ke internal backend Go
    rewrite ^/bestrong-ai/(.*)$ /api/$1 break;

    proxy_pass http://bestrong_backend_upstream;
    proxy_http_version 1.1;

    # Pengaturan Wajib SSE: Zero Buffering & Infinite Keep-Alive
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_set_header Cache-Control "no-cache, no-transform";
    proxy_set_header X-Accel-Buffering "no";

    # Timeout panjang (1 Jam / 3600s) untuk koneksi SSE streaming persisten
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;

    # Header forward standar & kredensial
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header BeStrong-API-Key $http_bestrong_api_key;
    proxy_pass_request_headers on;
}

# ------------------------------------------------------------------------------
# 2. RUTE UMUM REST API CRUD (/api/v1/chat/*) & MCP JSON-RPC MESSAGES
# Normalisasi URL: tangani baik /bestrong-ai/api/... maupun /bestrong-ai/...
# ------------------------------------------------------------------------------
location /bestrong-ai/ {
    # Mencegah double-prefix /api/api/ jika client mengirimkan /bestrong-ai/api/...
    rewrite ^/bestrong-ai/api/(.*)$ /api/$1 break;
    rewrite ^/bestrong-ai/(.*)$ /api/$1 break;

    proxy_pass http://bestrong_backend_upstream;
    proxy_http_version 1.1;

    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # Penerusan Header Otorisasi & Kunci API
    proxy_set_header Authorization $http_authorization;
    proxy_set_header BeStrong-API-Key $http_bestrong_api_key;

    # Batas waktu standar REST API
    proxy_connect_timeout 60s;
    proxy_send_timeout 150s;
    proxy_read_timeout 150s;
}
```

---

### 6.4. Checklist Kesiapan Produksi (Production Readiness Checklist)

Sebelum melakukan deployment aplikasi frontend ke lingkungan produksi Bapenda, pastikan seluruh daftar periksa berikut telah terpenuhi:

- [ ] **Pemisahan URL Lingkungan**: Frontend mengarah ke `/bestrong-ai` (bukan `/bestrong-api`).
- [ ] **BFF Architecture**: Tidak ada API Key OpenAI, Claude, atau token rahasia backend Go yang diekspos melalui `NEXT_PUBLIC_*` pada bundel JavaScript klien.
- [ ] **HybridAuth Handshake**: Koneksi SSE klien browser menyertakan parameter `?token=...` secara benar.
- [ ] **Dynamic Discovery**: Target pesan JSON-RPC POST diperoleh secara dinamis dari event SSE `endpoint`.
- [ ] **Safety Ceiling**: Konstanta batas loop agen `MAX_ITERATIONS = 5` terpasang secara aktif untuk mencegah kebocoran biaya (*cost overrun*).
- [ ] **Parameter Mapping**: Pemetaan `mode` (harian/mingguan/bulanan) untuk `get_kinerja_growth` dan larangan `kd_wil: "all"` pada `get_spatial_ranking` telah divalidasi.
- [ ] **Audit FinOps Dua Arah**: Setiap balasan asisten berhasil dicatat ke `POST /api/v1/chat/sessions/:id/messages` beserta `prompt_tokens`, `completion_tokens`, dan `latency_ms`.
- [ ] **Indikator UI Cadangan**: Kartu penolakan Layer 1 Guardrail (*Refusal Card*) dan Lencana Tingkatan Data (*DataSourceBadge*) terpasang dengan baik.
- [ ] **Timeout Handling**: Batas waktu 10s MCP dan 30s LLM telah diuji saat kondisi jaringan lambat.
- [ ] **Nginx Zero Buffering**: Header `X-Accel-Buffering: no` aktif pada reverse proxy produksi untuk menjamin kelancaran streaming SSE.

---
*Dokumen ini diterbitkan sebagai panduan implementasi resmi antarmuka AI Bapenda Jawa Barat. Seluruh revisi skema wajib dikoordinasikan dengan Tim Arsitektur Backend Go BeStrong.*
