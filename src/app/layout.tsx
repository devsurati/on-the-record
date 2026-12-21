import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { DEMO } from "@/lib/demo";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "On the Record — Dev Surati's stock predictions", template: "%s · On the Record" },
  description:
    "Dev Surati's dated, specific stock predictions. Locked when made, scored automatically, wins and misses — nothing deleted.",
};

export const viewport: Viewport = { themeColor: "#0b0d10" };

const NAV = [
  { href: "/", label: "Scorecard" },
  { href: "/predictions", label: "Predictions" },
  { href: "/methodology", label: "Methodology" },
  { href: "/unverified", label: "Unverified archive" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-CA" className={`${inter.variable} ${mono.variable} antialiased`}>
      <body className="min-h-dvh flex flex-col font-sans">
        {DEMO && (
          <div className="bg-miss text-ground text-center text-sm font-semibold py-1.5">
            Demo data (development only) — not real predictions
          </div>
        )}
        <header className="border-b border-line-soft">
          <nav className="mx-auto max-w-5xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <Link href="/" className="text-ink hover:text-ink font-bold text-lg">
              On the Record <span className="text-muted font-normal">· Dev Surati</span>
            </Link>
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link href={n.href}>{n.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </header>

        <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 sm:py-10">{children}</main>

        <footer className="border-t border-line-soft">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 text-sm text-muted flex flex-wrap justify-between gap-3">
            <p>Personal forecasts for educational purposes. Not investment advice.</p>
            <p>
              Prices: Twelve Data · Times: America/Toronto · <Link href="/methodology">How this works</Link>
            </p>
          </div>
        </footer>
        <Analytics />
      </body>
    </html>
  );
}
