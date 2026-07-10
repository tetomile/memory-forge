import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";
import { PRODUCT } from "@/config/product";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const forwardedHost = requestHeaders.get("x-forwarded-host");
  const host = forwardedHost || requestHeaders.get("host");
  const safeHost = host && /^[a-z0-9.-]+(?::\d+)?$/i.test(host) ? host : "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") === "https" ? "https" : "http";
  const metadataBase = new URL(`${protocol}://${safeHost}`);
  const socialImage = new URL("/og.png", metadataBase).toString();

  return {
    metadataBase,
    title: {
      default: PRODUCT.name,
      template: `%s · ${PRODUCT.name}`,
    },
    description: PRODUCT.description,
    openGraph: {
      type: "website",
      locale: "ja_JP",
      siteName: PRODUCT.name,
      title: `${PRODUCT.name} — PDFを、思い出せる知識へ`,
      description: PRODUCT.description,
      images: [{ url: socialImage, width: 1536, height: 1024, alt: PRODUCT.tagline }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${PRODUCT.name} — PDFを、思い出せる知識へ`,
      description: PRODUCT.description,
      images: [socialImage],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>{children}</body>
    </html>
  );
}
