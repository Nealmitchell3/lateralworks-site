import type { Metadata } from "next";
import localFont from "next/font/local";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { siteConfig, siteOrganization } from "@/content/site-data";

// DM Sans is self-hosted from app/fonts so no build (Vercel or localhost)
// depends on reaching Google Fonts. Do not switch back to next/font/google.
const dmSans = localFont({
  src: [
    { path: "./fonts/dm-sans-latin-normal.woff2", weight: "300 700", style: "normal" },
    { path: "./fonts/dm-sans-latin-italic.woff2", weight: "300 700", style: "italic" },
  ],
  variable: "--font-dm-sans",
  display: "swap",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const defaultTitle = `${siteConfig.name} — ${siteConfig.tagline}`;
const description =
  "lateralworks delivers fast-time-to-market consulting, software, and training. 200+ FTTM projects since 1988. Silicon Valley.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: defaultTitle,
    template: `%s | ${siteConfig.name}`,
  },
  description,
  keywords: [
    "fast time to market",
    "FTTM",
    "product acceleration",
    "technology consulting",
    "schedule acceleration",
    "Silicon Valley consulting",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: siteConfig.name,
    title: defaultTitle,
    description,
    images: [
      {
        url: "https://lateralworks.com/og-image.png",
        width: 1200,
        height: 630,
        alt: "lateralworks — Silicon Valley management consulting",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: defaultTitle,
    description,
    images: ["https://lateralworks.com/og-image.png"],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={dmSans.variable}>
      <body>
        <Nav />
        <main>{children}</main>
        <Footer />
        <Analytics />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(siteOrganization) }}
        />
      </body>
    </html>
  );
}
