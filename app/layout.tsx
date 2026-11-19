import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BE STRONG Copilot — Bapenda Jawa Barat",
  description:
    "Sistem Pendukung Keputusan Eksekutif Pendapatan Daerah Jawa Barat (Port 3031)",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="antialiased min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
