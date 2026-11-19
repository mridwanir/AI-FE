"use client";

import React from "react";

export interface DataSourceBadgeProps {
  tier: "LIVE_CENTRAL" | "SNAPSHOT" | string;
  waktuUpdate?: string;
  className?: string;
}

export interface DataSourceBadgeState {
  tier: "LIVE_CENTRAL" | "SNAPSHOT" | string;
  label: string;
  isLive: boolean;
  pulseClass: string;
}

export function formatDataSourceBadge(
  tier: "LIVE_CENTRAL" | "SNAPSHOT" | string,
  waktuUpdate?: string
) {
  const isLive = tier === "LIVE_CENTRAL";
  return {
    isLive,
    label: isLive ? "Live Samsat Terpusat" : "Snapshot Cache Terjadwal",
    badgeClass: isLive
      ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
      : "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    dotClass: isLive ? "bg-emerald-500 animate-pulse" : "bg-amber-500",
    waktuUpdate,
  };
}

export function evaluateDataSourceBadge(tier: string): DataSourceBadgeState {
  const isLive = tier === "LIVE_CENTRAL";
  return {
    tier,
    label: isLive ? "Live Samsat Terpusat" : "Snapshot Cache Terjadwal",
    isLive,
    pulseClass: isLive ? "bg-emerald-500 animate-pulse" : "bg-amber-500",
  };
}

export const DataSourceBadge: React.FC<DataSourceBadgeProps> = ({
  tier,
  waktuUpdate,
  className = "",
}) => {
  const { isLive, label, badgeClass, dotClass } = formatDataSourceBadge(tier, waktuUpdate);

  return (
    <div
      className={`inline-flex items-center space-x-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border ${badgeClass} ${className}`.trim()}
      title={isLive ? "Data langsung dari basis data Samsat terpusat" : "Data dari snapshot cache terjadwal"}
    >
      <span className={`h-2 w-2 rounded-full ${dotClass}`} />
      <span>{label}</span>
      {waktuUpdate && (
        <span className="text-[10px] opacity-75">({waktuUpdate})</span>
      )}
    </div>
  );
};

export default DataSourceBadge;
