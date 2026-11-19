/**
 * lib/mcp/toolSchemas.ts
 * Schemas for 5 analytical BeStrong MCP Tools for OpenAI and Anthropic SDKs.
 * Payloads are designed for token efficiency (< 1.5 KB / 1536 bytes).
 * Reference: FRONTEND_MCP_AGENT_INTEGRATION.md (lines 635-888), SCOPE.md
 */

import type { ChatCompletionTool } from "openai/resources/chat/completions";
import type { Tool as AnthropicTool } from "@anthropic-ai/sdk/resources/messages";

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
            description:
              "Kode wilayah cabang P3D Samsat (contoh: '20100' untuk Depok, '10200' untuk Cibinong) atau 'all' untuk konsolidasi Provinsi Jawa Barat.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description:
              "Tingkat kedalaman data: 'summary' (<1.5 KB payload ringkas hemat token) atau 'full' (lengkap dengan performa kanal & kepatuhan). Default: 'summary'.",
          },
          force_refresh: {
            type: "boolean",
            description:
              "Paksa bypass cache in-memory untuk mengambil data transaksi live terbaru. Default: false.",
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
            description:
              "Kode wilayah cabang P3D Samsat atau 'all' untuk seluruh Provinsi Jawa Barat.",
          },
          horizon: {
            type: "string",
            enum: ["all", "tomorrow", "next_week", "month_close"],
            description:
              "Cakupan horizon proyeksi: 'all', 'tomorrow', 'next_week', atau 'month_close'. Default: 'all'.",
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
            description:
              "Kode wilayah cabang P3D Samsat atau 'all' untuk Provinsi Jawa Barat.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description:
              "Tingkat rincian: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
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
            enum: ["harian", "mingguan", "bulanan", "tahunan"],
            description:
              "Pilih 'tahunan' untuk rekap komparasi seluruh bulan dalam setahun, atau 'bulanan' untuk satu bulan spesifik.",
          },
          date: {
            type: "string",
            description:
              "Tanggal evaluasi dalam format ISO YYYY-MM-DD (harian/mingguan), YYYY-MM (bulanan), atau YYYY (tahunan).",
          },
          kd_wil: {
            type: "string",
            description:
              "Kode cabang Samsat atau 'all' untuk seluruh wilayah Jawa Barat. Default: 'all'.",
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
            description:
              "Kode cabang P3D Samsat individual (contoh: '20100' untuk Depok). PERHATIAN: Dilarang menggunakan 'all' karena ranking hanya berlaku untuk cabang individual.",
          },
          detail_level: {
            type: "string",
            enum: ["summary", "full"],
            description:
              "Tingkat kedalaman data: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
          },
        },
        required: ["kd_wil"],
      },
    },
  },
];

export const BESTRONG_ANTHROPIC_TOOLS: AnthropicTool[] = [
  {
    name: "get_executive_insight",
    description:
      "Mengambil profil capaian pendapatan PKB eksekutif, status resmi Kepgub Bapenda Jabar No. 373/HK.02.03/Renbang, estimasi akhir tahun, potensi shortfall, serta kuota operasional harian R4 dan R2.",
    input_schema: {
      type: "object",
      properties: {
        kd_wil: {
          type: "string",
          description:
            "Kode wilayah cabang P3D Samsat (contoh '20100' untuk Depok) atau 'all' untuk Provinsi Jawa Barat.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description:
            "Tingkat kedalaman data: 'summary' (<1.5 KB payload) atau 'full'. Default: 'summary'.",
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
          description:
            "Kode wilayah cabang P3D Samsat atau 'all' untuk seluruh Provinsi Jawa Barat.",
        },
        horizon: {
          type: "string",
          enum: ["all", "tomorrow", "next_week", "month_close"],
          description:
            "Horizon proyeksi: 'all', 'tomorrow', 'next_week', atau 'month_close'. Default: 'all'.",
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
          description:
            "Kode wilayah cabang P3D Samsat atau 'all' untuk Provinsi Jawa Barat.",
        },
        detail_level: {
          type: "string",
          enum: ["summary", "full"],
          description:
            "Tingkat rincian: 'summary' (<1.5 KB) atau 'full'. Default: 'summary'.",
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
          enum: ["harian", "mingguan", "bulanan", "tahunan"],
          description:
            "Pilih 'tahunan' untuk rekap komparasi seluruh bulan dalam setahun, atau 'bulanan' untuk satu bulan spesifik.",
        },
        date: {
          type: "string",
          description:
            "Tanggal evaluasi dalam format ISO YYYY-MM-DD (harian/mingguan), YYYY-MM (bulanan), atau YYYY (tahunan).",
        },
        kd_wil: {
          type: "string",
          description:
            "Kode cabang Samsat atau 'all' untuk seluruh wilayah Jawa Barat. Default: 'all'.",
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
          description:
            "Kode cabang P3D Samsat individual (contoh: '20100' untuk Depok). PERHATIAN: Dilarang menggunakan 'all'.",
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
