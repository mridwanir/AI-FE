"use client";

import React from "react";

export interface DomainRefusalCardProps {
  onSuggestTopic?: (topic: string) => void;
  title?: string;
  message?: string;
  warningText?: string;
  suggestedTopics?: string[];
  className?: string;
}

export type RefusalCardProps = DomainRefusalCardProps;

export const SAMSAT_SUGGESTED_TOPICS = [
  "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?",
  "Cek ranking dan anomali Samsat Kota Depok",
  "Berapa proyeksi penerimaan kas PKB T+1 esok hari?",
  "Lihat estimasi shortfall dan kuota harian R4 Cibinong",
];

export interface DomainRefusalCardData {
  title: string;
  message: string;
  warningText: string;
  suggestedTopics: string[];
}

export function createDomainRefusalData(): DomainRefusalCardData {
  return {
    title: "Batasan Domain Mandat Kedinasan",
    message:
      "Mohon maaf, saya adalah Asisten Khusus Sistem Pendukung Keputusan Eksekutif Bapenda Jawa Barat (BE STRONG). Mandat saya terbatas secara eksklusif pada analisis target dan realisasi Pajak Kendaraan Bermotor (PKB) Jawa Barat.",
    warningText:
      "Pertanyaan seputar topik umum (kuliner, hiburan, pemrograman umum) tidak dapat dilayani demi menjaga efisiensi operasional dan marwah kedinasan.",
    suggestedTopics: [
      "Bagaimana evaluasi pacing PKB Jawa Barat hari ini?",
      "Cek ranking dan anomali Samsat Kota Depok",
      "Berapa proyeksi penerimaan kas PKB T+1 esok hari?",
      "Lihat estimasi shortfall dan kuota harian R4 Cibinong",
    ],
  };
}

export const DomainRefusalCard: React.FC<DomainRefusalCardProps> = ({
  onSuggestTopic,
  title,
  message,
  warningText,
  suggestedTopics = SAMSAT_SUGGESTED_TOPICS,
  className = "",
}) => {
  const defaultData = createDomainRefusalData();
  const displayTitle = title || defaultData.title;
  const displayMessage =
    message ||
    "Mohon maaf, saya adalah Asisten Khusus Sistem Pendukung Keputusan Eksekutif Bapenda Jawa Barat (BE STRONG). Tugas saya terbatas secara eksklusif pada analisis kinerja, target realisasi, kepatuhan, dan proyeksi Pajak Kendaraan Bermotor (PKB) Jawa Barat.";
  const displayWarning = warningText || defaultData.warningText;

  return (
    <div
      className={`my-3 rounded-xl border border-amber-300 bg-amber-50/80 p-4 shadow-sm dark:border-amber-800/80 dark:bg-amber-950/40 ${className}`.trim()}
      role="alert"
    >
      <div className="flex items-start space-x-3">
        <div className="mt-0.5 flex-shrink-0 text-amber-600 dark:text-amber-400">
          <svg
            className="h-5 w-5"
            fill="currentColor"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
              clipRule="evenodd"
            />
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {displayTitle}
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
            {displayMessage}
          </p>
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
            {displayWarning}
          </p>

          <div className="mt-3">
            <span className="text-[11px] font-medium uppercase tracking-wider text-amber-900 dark:text-amber-200">
              Rekomendasi Topik Analisis:
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {suggestedTopics.map((topic, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSuggestTopic?.(topic)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-left text-xs text-amber-900 transition hover:bg-amber-100 hover:border-amber-400 dark:bg-slate-900 dark:text-amber-300 dark:border-amber-800 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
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

export default DomainRefusalCard;
