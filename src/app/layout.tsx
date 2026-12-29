import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { getSidebarCounts } from "@/lib/navigation/counts";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "RFP Manager",
  description:
    "Self-hosted, fact-guarded workspace for tracking, scoring, and drafting RFP responses.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('rfp_theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const counts = getSidebarCounts();

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <Suspense fallback={<div className="min-h-screen bg-[var(--bg-surface)]" />}>
          <AppShell counts={counts}>{children}</AppShell>
        </Suspense>
      </body>
    </html>
  );
}
