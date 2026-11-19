/**
 * lib/types/mcp.ts
 * Model Context Protocol (MCP) JSON-RPC 2.0 and Analytical Tool DTO interfaces.
 * Reference: FRONTEND_MCP_AGENT_INTEGRATION.md (lines 280-380, 640-770), SCOPE.md
 */

export type MCPConnectionState =
  | "DISCONNECTED"
  | "CONNECTING"
  | "CONNECTED"
  | "RECONNECTING"
  | "FAILED";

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
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface JSONRPCNotification {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
}

export interface JSONRPCResponse<T = unknown> {
  jsonrpc: "2.0";
  id?: number | string;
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

// ==============================================================================
// 5 Analytical MCP Tool DTOs (< 1.5 KB Pruned Payloads)
// ==============================================================================

/**
 * Tool 1: get_executive_insight output DTO
 */
export interface ExecutiveInsightDTO {
  kd_wil: string;
  nama_wilayah: string;
  klaster: string;
  tanggal_data: string;
  data_source_tier: "LIVE_CENTRAL" | "SNAPSHOT";
  target_tahunan_rp: number;
  target_tahunan_formatted: string;
  realisasi_kumulatif_rp: number;
  realisasi_kumulatif_formatted: string;
  persentase_capaian: number;
  status_capaian: "AMAN" | "WARNING" | "KRITIS";
  label_status_resmi: string;
  estimasi_akhir_tahun_rp: number;
  estimasi_akhir_tahun_formatted: string;
  estimasi_akhir_tahun_persen: number;
  potensi_shortfall_rp: number;
  potensi_shortfall_formatted: string;
  sisa_hari_kerja: number;
  target_harian_minimal_rp: number;
  target_harian_minimal_formatted: string;
  kuota_unit_r4_per_hari: number;
  kuota_unit_r2_per_hari: number;
}

/**
 * Tool 2: get_multi_horizon_forecast output DTO
 */
export interface MultiHorizonForecastDTO {
  kd_wil: string;
  nama_wilayah: string;
  horizon_requested: string;
  tanggal_evaluasi: string;
  pacing: {
    cutoff_time: string;
    intraday_actual_rp: number;
    intraday_actual_formatted: string;
    estimated_close_rp: number;
    estimated_close_formatted: string;
    pacing_fraction: number;
    confidence_score: number;
  };
  tomorrow?: {
    tanggal: string;
    nama_hari: string;
    proyeksi_kas_rp: number;
    proyeksi_kas_formatted: string;
    proyeksi_unit_total: number;
    proyeksi_unit_r2: number;
    proyeksi_unit_r4: number;
    lower_bound_95_rp: number;
    upper_bound_95_rp: number;
  };
  next_week?: {
    tanggal_mulai: string;
    tanggal_selesai: string;
    proyeksi_kas_rp: number;
    proyeksi_kas_formatted: string;
    proyeksi_unit_total: number;
  };
  month_close?: {
    target_bulanan_rp: number;
    estimasi_akhir_bulan_rp: number;
    estimasi_akhir_bulan_formatted: string;
    gap_bulanan_rp: number;
    gap_bulanan_formatted: string;
    status: string;
  };
}

/**
 * Tool 3: get_seasonal_forecast output DTO
 */
export interface SeasonalForecastDTO {
  kd_wil: string;
  nama_wilayah: string;
  tahun_berjalan: number;
  target_tahunan_rp: number;
  target_tahunan_formatted: string;
  realisasi_saat_ini_rp: number;
  realisasi_saat_ini_formatted: string;
  persen_saat_ini: number;
  sisa_hari_kerja_q4: number;
  skenario_konservatif_rp: number;
  skenario_konservatif_formatted: string;
  skenario_konservatif_persen: number;
  skenario_moderat_optimis_rp: number;
  skenario_moderat_optimis_formatted: string;
  skenario_moderat_optimis_persen: number;
  shortfall_alami_rp: number;
  shortfall_alami_formatted: string;
  kuota_pencairan_ktmdu_harian_rp: number;
  kuota_pencairan_ktmdu_harian_formatted: string;
  target_unit_r4_ktmdu_per_hari: number;
}

/**
 * Tool 4: get_kinerja_growth output DTO
 */
export interface KinerjaGrowthDTO {
  mode: "harian" | "mingguan" | "bulanan";
  date: string;
  kd_wil: string;
  scope: string;
  pertumbuhan_kbm_persen: number;
  pertumbuhan_pkb_persen: number;
  kbm_berjalan: number;
  kbm_tahun_lalu: number;
  pkb_berjalan_rp: number;
  pkb_berjalan_formatted: string;
  pkb_tahun_lalu_rp: number;
  pkb_tahun_lalu_formatted: string;
  kategori_id: number;
  kategori_nama: string;
  kategori_definisi: string;
  is_organik_murni: boolean;
  catatan_kualitas_pembanding: string;
}

/**
 * Tool 5: get_spatial_ranking output DTO
 */
export interface SpatialRankingDTO {
  kd_wil: string;
  nama_wilayah: string;
  klaster: string;
  korwil: string;
  peringkat_provinsi: number;
  total_cabang_provinsi: number;
  peringkat_korwil: number;
  total_cabang_korwil: number;
  peringkat_klaster: number;
  total_cabang_klaster: number;
  capaian_persen: number;
  rata_klaster_persen: number;
  gap_persen_vs_rata_klaster: number;
  porsi_r4_persen: number;
  rata_porsi_r4_klaster_persen: number;
  gap_porsi_r4_persen: number;
  is_kawasan_industri: boolean;
  anomali_flag: "NORMAL" | "ANOMALY";
  diagnosis_singkat: string;
}
