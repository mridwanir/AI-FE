# Panduan Integrasi Frontend: Real-Time SSE Chat Streaming Backend BeStrong

> **Dokumen Resmi untuk Tim Pengembang Frontend (Web / Mobile)**  
> **Versi API:** v1.2.0 (Dual-Mode: Synchronous JSON & Real-Time SSE Streaming)  
> **Target Lingkungan:** Production Server VM Bapenda Jawa Barat & Localhost Dev  
> **Tanggal Rilis:** November 2026  

---

## 1. Ringkasan Eksekutif & Apa yang Baru?

Backend BeStrong kini mendukung **dua mode integrasi** yang berjalan berdampingan secara harmonis:

1. **Mode 1: Synchronous REST JSON (`POST /api/v1/chat`)** *(Eksisting / Default)*
   * Klien mengirim pesan $\rightarrow$ Menunggu 5–7 detik $\rightarrow$ Menerima satu objek JSON utuh (berisi narasi lengkap, memori percakapan, dan komponen visual Generative UI).
   * **Status:** Tetap didukung 100% tanpa perubahan (*Zero Breaking Change*).
2. **Mode 2: Real-Time SSE Streaming (`POST /api/v1/chat/completions`)** *(Fitur Baru)*
   * Klien mengirim pesan $\rightarrow$ Dalam **< 1 detik**, teks jawaban mulai mengalir kata per kata (*typewriter effect*) melalui protokol **Server-Sent Events (SSE)**.
   * Disertai event status saat alat analitik sedang menghitung data (*tool execution indicator*) dan event penutup berisi rekap audit FinOps token.

Dokumen ini disusun khusus untuk memandu tim frontend mengadopsi **Mode 2 (Streaming)** guna menghadirkan pengalaman pengguna modern seperti ChatGPT / Claude pada antarmuka web Pimpinan Bapenda.

---

## 2. Spesifikasi Endpoint Streaming (`POST /api/v1/chat/completions`)

### 2.1. URL & Metode HTTP
* **Metode:** `POST`
* **URL:**
  * **Lokal Dev:** `http://localhost:8082/api/v1/chat/completions`
  * **Server Internal Bapenda:** `http://172.27.77.128:8084/api/v1/chat/completions` *(atau prefix `/bestrong-ai/api/v1/chat/completions`)*
  * **Production Resmi:** `https://bestrong.bapenda.jabarprov.go.id/bestrong-ai/api/v1/chat/completions`

### 2.2. HTTP Request Headers
```http
Content-Type: application/json
Accept: text/event-stream
BeStrong-API-Key: dev-mcp-key-12345
```
*(Catatan: Pada lingkungan production, gunakan API Key resmi yang diberikan oleh tim backend / devops).*

### 2.3. Request Body (JSON)
Payload dirancang sangat ringkas dan aman:

```json
{
  "session_id": "8a3d6f12-9c4b-4a5e-b2d1-7b790f3445e1",
  "message": "Bagaimana realisasi capaian Samsat Depok hari ini?",
  "tier": "fast"
}
```

#### Penjelasan Parameter:
| Field | Tipe | Wajib? | Keterangan |
| :--- | :---: | :---: | :--- |
| `session_id` | `string (UUID)` | Opsional | UUID sesi percakapan. Jika belum ada (chat baru), kirim string kosong `""` atau hilangkan; backend akan mengembalikan `session_id` baru di akhir stream. |
| `message` | `string` | **Wajib** | Pertanyaan atau instruksi dari pengguna / pimpinan. |
| `tier` | `string` | Opsional | Tingkatan model AI: `"fast"` (rekomendasi: respons cepat & hemat biaya) atau `"deep"` (analisis mendalam). Default: `"fast"`. |

> ⚠️ **Catatan Keamanan Backend:**
> Dilarang mengirim field `user_id` atau nama model fisik (seperti `model: "gpt-6-luna"`) di dalam body JSON. Backend akan otomatis menolak request tersebut dengan status **HTTP 400 Bad Request** demi mencegah *user spoofing* dan pembengkakan kuota FinOps.

---

## 3. Protokol & Siklus Event Streaming (SSE Stream)

Saat request dikirim dengan header `Accept: text/event-stream`, backend akan membuka *stream* dan memancarkan 4 jenis event:

```
[Klien Mengirim Request]
        │
        ├──> event: tool_start  (Saat AI memanggil tool analitik Bapenda)
        │
        ├──> event: delta       (Teks jawaban mengalir kata demi kata, berulang-ulang)
        │
        ├──> event: done        (Streaming selesai, menyertakan session_id & audit FinOps)
        │
        └──> (Connection Closed secara otomatis)
```

### 3.1. Rincian Tipe Event

#### 1. `event: tool_start`
Dipancarkan saat model AI memutuskan untuk mengambil data riil Samsat ke *engine* analitik Go.
* **Payload data:**
  ```json
  {
    "tool": "get_executive_insight",
    "status": "computing"
  }
  ```
* **Aksi di UI:** Tampilkan animasi indikator loading halus, misalnya: *"Mengambil data capaian Samsat Depok..."*.

#### 2. `event: delta`
Dipancarkan berkali-kali secara instan saat AI menghasilkan kata/kalimat.
* **Payload data:**
  ```json
  {
    "content": "Realisasi "
  }
  ```
* **Aksi di UI:** Tambahkan (*append*) nilai `content` ke balon pesan asisten di layar secara *real-time*.

#### 3. `event: done`
Dipancarkan tepat satu kali di akhir percakapan sebagai penanda bahwa seluruh sintesis selesai.
* **Payload data:**
  ```json
  {
    "session_id": "8a3d6f12-9c4b-4a5e-b2d1-7b790f3445e1",
    "message_id": "9fd2719a-c45f-4d51-87c2-8419bf811a20",
    "model": "gpt-6-luna",
    "tools_used": ["get_executive_insight"],
    "prompt_tokens": 1240,
    "completion_tokens": 215,
    "total_tokens": 1455,
    "cost_usd": 0.000315,
    "cost_idr": 5.15,
    "latency_ms": 2840
  }
  ```
* **Aksi di UI:** 
  * Simpan `session_id` untuk digunakan pada pesan berikutnya (*multi-turn*).
  * Matikan status loading/mengetik.
  * Tampilkan informasi latensi atau badge biaya token jika antarmuka memiliki widget FinOps.

#### 4. `event: error`
Dipancarkan jika terjadi kegagalan (misalnya kuota bulanan FinOps habis atau parameter tidak valid).
* **Payload data:**
  ```json
  {
    "code": "BUDGET_CUTOFF_EXCEEDED",
    "message": "Pagu anggaran bulanan AI telah mencapai batas maksimum."
  }
  ```

---

## 4. Contoh Kode Implementasi di Sisi Frontend

### 4.1. Menggunakan Native JavaScript / TypeScript (`fetch` + `ReadableStream`)
Fungsi modular berikut dapat langsung disalin ke proyek frontend Anda (kompatibel dengan React, Vue, Svelte, atau Vanilla JS):

```typescript
export interface StreamChatParams {
  baseUrl: string;
  apiKey: string;
  sessionId?: string;
  message: string;
  tier?: "fast" | "deep";
  onToolStart?: (toolName: string) => void;
  onDelta?: (textChunk: string) => void;
  onDone?: (meta: any) => void;
  onError?: (err: any) => void;
  signal?: AbortSignal; // Untuk tombol "Stop Generating"
}

export async function sendChatMessageStream({
  baseUrl,
  apiKey,
  sessionId,
  message,
  tier = "fast",
  onToolStart,
  onDelta,
  onDone,
  onError,
  signal,
}: StreamChatParams): Promise<void> {
  const url = `${baseUrl.replace(/\/+$/, "")}/api/v1/chat/completions`;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "BeStrong-API-Key": apiKey,
      },
      body: JSON.stringify({
        session_id: sessionId || undefined,
        message: message,
        tier: tier,
      }),
      signal: signal,
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      throw new Error(errJson.message || `HTTP Error ${response.status}`);
    }

    if (!response.body) {
      throw new Error("ReadableStream tidak didukung oleh browser ini.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || ""; // Simpan sisa baris yang belum utuh

      let currentEvent = "message";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          const jsonStr = line.slice(5).trim();
          try {
            const data = JSON.parse(jsonStr);

            if (currentEvent === "tool_start" && onToolStart) {
              onToolStart(data.tool);
            } else if (currentEvent === "delta" && onDelta) {
              onDelta(data.content || "");
            } else if (currentEvent === "done" && onDone) {
              onDone(data);
            } else if (currentEvent === "error" && onError) {
              onError(data);
            }
          } catch (e) {
            console.warn("Gagal parse baris SSE JSON:", jsonStr);
          }
        }
      }
    }
  } catch (error: any) {
    if (error.name === "AbortError") {
      console.log("Generasi teks dihentikan oleh pengguna.");
      return;
    }
    if (onError) onError(error);
  }
}
```

---

### 4.2. Contoh Implementasi Komponen React (Hook Sederhana)

```tsx
import React, { useState, useRef } from "react";
import { sendChatMessageStream } from "./chatStreamService";

export function ExecutiveChatWidget() {
  const [messages, setMessages] = useState<Array<{ role: string; text: string }>>([]);
  const [inputText, setInputText] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleSend = async () => {
    if (!inputText.trim() || isGenerating) return;

    const userText = inputText;
    setInputText("");
    
    // 1. Tampilkan pesan user dan siapkan balon pesan kosong untuk asisten
    setMessages((prev) => [
      ...prev,
      { role: "user", text: userText },
      { role: "assistant", text: "" },
    ]);

    setIsGenerating(true);
    setActiveTool(null);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    await sendChatMessageStream({
      baseUrl: "https://bestrong.bapenda.jabarprov.go.id/bestrong-ai",
      apiKey: "dev-mcp-key-12345",
      sessionId: sessionId || undefined,
      message: userText,
      signal: abortController.signal,
      onToolStart: (toolName) => {
        setActiveTool(`Menganalisis data via ${toolName}...`);
      },
      onDelta: (chunk) => {
        // Tempelkan teks yang mengalir langsung ke balon pesan asisten terakhir
        setMessages((prev) => {
          const updated = [...prev];
          const lastIdx = updated.length - 1;
          updated[lastIdx] = {
            ...updated[lastIdx],
            text: updated[lastIdx].text + chunk,
          };
          return updated;
        });
      },
      onDone: (meta) => {
        setSessionId(meta.session_id); // Kunci session_id untuk obrolan berikutnya
        setIsGenerating(false);
        setActiveTool(null);
      },
      onError: (err) => {
        console.error("Chat error:", err);
        setIsGenerating(false);
        setActiveTool(null);
      },
    });
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsGenerating(false);
      setActiveTool(null);
    }
  };

  return (
    <div className="chat-container">
      <div className="messages-area">
        {messages.map((m, idx) => (
          <div key={idx} className={`message-bubble ${m.role}`}>
            <strong>{m.role === "user" ? "Pimpinan:" : "BeStrong AI:"}</strong>
            <p>{m.text}</p>
          </div>
        ))}
        {activeTool && <div className="badge-tool">{activeTool}</div>}
      </div>

      <div className="input-area">
        <input
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Tanyakan analisis PKB atau capaian Samsat..."
          disabled={isGenerating}
        />
        {isGenerating ? (
          <button onClick={handleStop} className="btn-stop">Berhenti</button>
        ) : (
          <button onClick={handleSend} className="btn-send">Kirim</button>
        )}
      </div>
    </div>
  );
}
```

---

## 5. Fitur Unggulan & Praktik Terbaik (*Best Practices*)

1. **Kelanjutan Konteks Obrolan (*Multi-Turn Continuity*)**:
   * Simpan nilai `session_id` yang diterima dari event `done` pertama kali.
   * Sertakan `session_id` tersebut pada setiap pengiriman pesan berikutnya agar asisten AI mengingat konteks wilayah Samsat yang sedang dibahas sebelumnya (*Smart Working Memory*).
2. **Tombol "Stop Generating" (*AbortController*)**:
   * Gunakan `AbortSignal` seperti pada contoh kode di atas. Jika pimpinan ingin menghentikan jawaban yang terlalu panjang, panggil `abortController.abort()`.
   * Backend Go secara otomatis mendeteksi pemutusan koneksi dan tetap menyimpan token yang sudah terpakai ke Supabase melalui *Detached Context* tanpa merusak database.
3. **Pemberitahuan Status Alat (*Tool Progress Indicator*)**:
   * Saat event `tool_start` diterima, tampilkan lencana animasi kecil (misal: *"Mengambil capaian Kepgub 373..."*). Ini membuat antarmuka terasa transparan dan responsif.
4. **Fallback Aman (*Graceful Fallback*)**:
   * Jika sewaktu-waktu koneksi jaringan klien tidak mendukung streaming (misal diblokir oleh antivirus atau proxy klien lama), Anda tetap bisa memanggil rute synchronous biasa di `POST /api/v1/chat`.

---

## 6. Kontak & Dukungan Integrasi
Jika tim pengembang frontend membutuhkan penyesuaian header CORS, kunci API tambahan untuk testing, atau simulasi payload data, silakan berkoordinasi langsung dengan Tim Backend & DevOps BeStrong Bapenda Jabar.
