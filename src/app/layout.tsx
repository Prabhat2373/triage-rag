import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import { initializeTheme } from "@/lib/theme";

export const metadata: Metadata = {
  title: "TriageRAG - Private Incident & Support Resolution Copilot",
  description: "Private AI incident and support resolution copilot using Next.js, pgvector, and local Ollama.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const onVercel = process.env.VERCEL === "1";
  const speedInsightsPath = process.env.VERCEL_SPEED_INSIGHTS_SCRIPT_PATH || "/_vercel/speed-insights/script.js";

  return (
    <html lang="en" className="h-full antialiased dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initializeTheme }} />
      </head>
      <body className="min-h-full flex flex-col bg-slate-950 text-slate-100 font-sans">
        {children}
        {onVercel && (
          <>
            <Analytics />
            <Script id="vercel-speed-insights-init">
              {`window.si = window.si || function () { (window.siq = window.siq || []).push(arguments); };`}
            </Script>
            <Script id="vercel-speed-insights" src={speedInsightsPath} />
          </>
        )}
      </body>
    </html>
  );
}
