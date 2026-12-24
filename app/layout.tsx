import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { LANGUAGE_BOOT_SCRIPT } from "@/lib/i18n/boot";
import { DEFAULT_LOCALE } from "@/lib/i18n/locale";
import { siteOriginForMetadata } from "@/lib/request-origin";
import "./globals.css";
import "./profile.css";
import "./sky.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const title = "Constellation — GitHub Profile Observatory";
const description =
  "The sky map of any GitHub profile: every public repository is a star.";

export async function generateMetadata(): Promise<Metadata> {
  const siteOrigin = await siteOriginForMetadata();

  return {
    metadataBase: new URL(siteOrigin),
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      url: siteOrigin,
      images: [{
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "Every repository, a star. Beside the words, the star chart of the repositories of @antfu.",
      }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og.png"],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // The variables sit on <html> because :root builds --mono from them.
    // The script below may already have changed the language when React arrives.
    <html
      lang={DEFAULT_LOCALE}
      className={`${geistSans.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: LANGUAGE_BOOT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
