/**
 * lib/utils/formatters.ts
 * Indonesian Locale Formatting Utilities for Bapenda Jabar Copilot.
 * Provides resilient, localized formatting for currency (IDR), numbers, dates, compact notations, percentages, and latencies.
 */

// ============================================================================
// Types & Interfaces
// ============================================================================

export interface FormatIDROptions {
  /**
   * Whether to include the "Rp " prefix.
   * @default true
   */
  showPrefix?: boolean;

  /**
   * Decimal places to display.
   * In standard Indonesian Rupiah convention, cash amounts have no sen/decimals (0).
   * @default 0
   */
  decimals?: number;

  /**
   * Placement of the negative sign when amount is negative.
   * - "sign-first": "-Rp 24.600" (Indonesian standard / Intl.NumberFormat standard)
   * - "prefix-first": "Rp -24.600"
   * @default "sign-first"
   */
  negativePlacement?: "sign-first" | "prefix-first";
}

export type DatePresetStyle =
  | "default"    // "18 November 2026"
  | "full"       // "Rabu, 18 November 2026"
  | "long"       // "18 November 2026"
  | "medium"     // "18 Nov 2026"
  | "short"      // "18/11/26"
  | "with-time"  // "18 Nov 2026, 14.30"
  | "time-only"; // "14.30"

export interface FormatDateOptions extends Intl.DateTimeFormatOptions {
  /**
   * Standard style preset.
   */
  preset?: DatePresetStyle;

  /**
   * Timezone override (defaults to local / browser environment or Asia/Jakarta).
   */
  timeZone?: string;

  /**
   * Locale override (defaults to "id-ID").
   */
  locale?: string;
}

export interface FormatCompactOptions {
  /**
   * Locale for compact notation: "id-ID" (e.g. 500 rb, 1,2 jt, 2,5 M) or "en-US" (e.g. 500K, 1.2M, 2.5B).
   * @default "id-ID"
   */
  locale?: string;

  /**
   * Maximum fraction digits.
   * @default 1
   */
  maximumFractionDigits?: number;
}

export interface FormatPercentOptions {
  /**
   * If true, input is treated as ratio (e.g. 0.7845 -> 78,45%).
   * If false, input is treated as percentage value (e.g. 78.45 -> 78,45%).
   * @default false
   */
  isRatio?: boolean;

  /**
   * Decimal places.
   * @default 2
   */
  decimals?: number;

  /**
   * Whether to include the "%" symbol.
   * @default true
   */
  showSymbol?: boolean;
}

// ============================================================================
// Formatting Functions
// ============================================================================

/**
 * Normalizes non-breaking space characters (\u00a0) emitted by Intl.NumberFormat to standard spaces.
 */
function normalizeSpace(str: string): string {
  return str.replace(/\u00a0/g, " ").trim();
}

/**
 * Formats a numerical amount into an Indonesian Rupiah (IDR) currency string.
 * Handles 0, negative values, decimals, and non-finite values gracefully.
 *
 * @example
 * formatIDR(24600) // "Rp 24.600"
 * formatIDR(0) // "Rp 0"
 * formatIDR(-24600) // "-Rp 24.600"
 * formatIDR(24600.75, { decimals: 2 }) // "Rp 24.600,75"
 * formatIDR(24600, { showPrefix: false }) // "24.600"
 */
export function formatIDR(
  amount: number,
  options?: FormatIDROptions
): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    return options?.showPrefix === false ? "0" : "Rp 0";
  }

  const showPrefix = options?.showPrefix ?? true;
  const decimals = options?.decimals ?? 0;
  const negativePlacement = options?.negativePlacement ?? "sign-first";

  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);

  let formattedNumber: string;
  if (decimals > 0) {
    formattedNumber = new Intl.NumberFormat("id-ID", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(absAmount);
  } else {
    formattedNumber = new Intl.NumberFormat("id-ID", {
      maximumFractionDigits: 0,
    }).format(Math.round(absAmount));
  }

  formattedNumber = normalizeSpace(formattedNumber);

  if (!showPrefix) {
    return isNegative ? `-${formattedNumber}` : formattedNumber;
  }

  if (isNegative) {
    return negativePlacement === "prefix-first"
      ? `Rp -${formattedNumber}`
      : `-Rp ${formattedNumber}`;
  }

  return `Rp ${formattedNumber}`;
}

/**
 * Formats numbers using the Indonesian locale (dot as thousand separator, comma as decimal separator).
 *
 * @example
 * formatNumber(1234567.89) // "1.234.567,89"
 * formatNumber(24600) // "24.600"
 */
export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "0";
  }

  const formatted = new Intl.NumberFormat("id-ID", options).format(value);
  return normalizeSpace(formatted);
}

/**
 * Formats ISO date strings, Date objects, or numeric timestamps into readable Indonesian dates.
 * Employs safe parsing for YYYY-MM-DD strings to avoid UTC-midnight timezone rollback.
 *
 * @example
 * formatDate("2026-11-18") // "18 November 2026"
 * formatDate(new Date(), { preset: "full" }) // "Rabu, 18 November 2026"
 * formatDate("2026-11-18T14:30:00Z", { preset: "with-time" }) // "18 Nov 2026, 21.30"
 */
export function formatDate(
  date: string | Date | number | null | undefined,
  options?: FormatDateOptions | DatePresetStyle
): string {
  if (!date) return "-";

  let dateObj: Date;
  if (typeof date === "string") {
    // Prevent timezone rollback on YYYY-MM-DD date-only strings
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
    if (dateOnlyMatch) {
      const year = Number(dateOnlyMatch[1]);
      const month = Number(dateOnlyMatch[2]) - 1;
      const day = Number(dateOnlyMatch[3]);
      dateObj = new Date(year, month, day);
    } else {
      dateObj = new Date(date);
    }
  } else if (typeof date === "number") {
    dateObj = new Date(date);
  } else {
    dateObj = date;
  }

  if (isNaN(dateObj.getTime())) {
    return typeof date === "string" ? date : "-";
  }

  // Resolve preset or options
  let preset: DatePresetStyle = "default";
  let formatOptions: Intl.DateTimeFormatOptions = {};
  let locale = "id-ID";

  if (typeof options === "string") {
    preset = options;
  } else if (options) {
    if (options.preset) preset = options.preset;
    if (options.locale) locale = options.locale;
    formatOptions = { ...options };
    delete (formatOptions as FormatDateOptions).preset;
    delete (formatOptions as FormatDateOptions).locale;
  }

  // If explicit Intl options were provided beyond preset, use them directly
  if (Object.keys(formatOptions).length > 0 && !options && typeof options !== "string") {
    return normalizeSpace(new Intl.DateTimeFormat(locale, formatOptions).format(dateObj));
  }

  switch (preset) {
    case "full":
      formatOptions = {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        ...formatOptions,
      };
      break;
    case "long":
    case "default":
      formatOptions = {
        day: "numeric",
        month: "long",
        year: "numeric",
        ...formatOptions,
      };
      break;
    case "medium":
      formatOptions = {
        day: "numeric",
        month: "short",
        year: "numeric",
        ...formatOptions,
      };
      break;
    case "short":
      formatOptions = {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        ...formatOptions,
      };
      break;
    case "with-time":
      formatOptions = {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        ...formatOptions,
      };
      break;
    case "time-only":
      formatOptions = {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        ...formatOptions,
      };
      break;
  }

  const formatted = new Intl.DateTimeFormat(locale, formatOptions).format(dateObj);
  return normalizeSpace(formatted);
}

/**
 * Formats large numerical values into compact notation (e.g. 500 rb, 1,2 jt, 2,5 M, 3,8 T).
 *
 * @example
 * formatCompactNumber(500000) // "500 rb"
 * formatCompactNumber(1200000) // "1,2 jt"
 * formatCompactNumber(2500000000) // "2,5 M"
 * formatCompactNumber(1200000, { locale: "en-US" }) // "1.2M"
 */
export function formatCompactNumber(
  value: number,
  options?: FormatCompactOptions
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "0";
  }

  const locale = options?.locale ?? "id-ID";
  const maximumFractionDigits = options?.maximumFractionDigits ?? 1;

  const formatted = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits,
  }).format(value);

  return normalizeSpace(formatted);
}

/**
 * Formats large currency amounts into compact Rupiah notation for KPI cards and widgets.
 *
 * @example
 * formatCompactIDR(2500000000) // "Rp 2,5 M"
 * formatCompactIDR(500000) // "Rp 500 rb"
 */
export function formatCompactIDR(
  amount: number,
  options?: FormatCompactOptions
): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    return "Rp 0";
  }

  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);
  const compactNum = formatCompactNumber(absAmount, options);

  return isNegative ? `-Rp ${compactNum}` : `Rp ${compactNum}`;
}

/**
 * Formats percentage numbers with Indonesian decimal comma and percentage sign.
 *
 * @example
 * formatPercent(78.45) // "78,45%"
 * formatPercent(0.7845, { isRatio: true }) // "78,45%"
 * formatPercent(100, { decimals: 0 }) // "100%"
 */
export function formatPercent(
  value: number,
  options?: FormatPercentOptions
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "0%";
  }

  const isRatio = options?.isRatio ?? false;
  const decimals = options?.decimals ?? 2;
  const showSymbol = options?.showSymbol ?? true;

  const percentageValue = isRatio ? value * 100 : value;
  const formattedNumber = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(percentageValue);

  const cleanNum = normalizeSpace(formattedNumber);
  return showSymbol ? `${cleanNum}%` : cleanNum;
}

/**
 * Formats latency duration in milliseconds into human-readable strings.
 *
 * @example
 * formatLatency(450) // "450 ms"
 * formatLatency(1850) // "1,85 s"
 */
export function formatLatency(latencyMs: number): string {
  if (typeof latencyMs !== "number" || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return "0 ms";
  }

  if (latencyMs < 1000) {
    return `${Math.round(latencyMs)} ms`;
  }

  const seconds = latencyMs / 1000;
  const formattedSeconds = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(seconds);

  return `${normalizeSpace(formattedSeconds)} s`;
}

/**
 * Formats token counts for FinOps badges and audit trails.
 *
 * @example
 * formatTokenCount(1500) // "1.500"
 * formatTokenCount(1500000, { compact: true }) // "1,5 jt"
 */
export function formatTokenCount(
  tokens: number,
  options?: { compact?: boolean }
): string {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens < 0) {
    return "0";
  }

  if (options?.compact) {
    return formatCompactNumber(tokens);
  }

  return formatNumber(Math.round(tokens));
}
