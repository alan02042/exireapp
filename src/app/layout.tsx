// src/app/layout.tsx
/* eslint-disable tailwindcss/classnames-order */
import type { Metadata } from "next";
import { Noto_Sans_JP, Croissant_One } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { Providers } from "@/components/Providers";
import { Toaster } from "@/components/ui/toaster";
import RegisterSW from "@/app/pwa/RegisterSW"; // ✅ import it here

// Pick only the weights you need (keeps bundle smaller)
const fontSans = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["100","300","400","500","700","900"],
  display: "swap",
  variable: "--font-sans",
});

const croissant = Croissant_One({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  variable: "--font-croissant",
});

export const metadata: Metadata = {
  title: "Exire",
  description: "Find your next adventure",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(fontSans.variable, croissant.variable)}
    >
      <head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/instantsearch.css@8/themes/satellite-min.css"
        />

        {/* PWA manifest & theme */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#0EA5E9" />
        <meta name="application-name" content="Exire" />

        {/* Icons */}
        <link rel="icon" href="/icons/favicon.ico" sizes="any" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />

        {/* iOS full-screen support */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta
          name="apple-mobile-web-app-status-bar-style"
          content="black-translucent"
        />
      </head>

      {/* ✅ RegisterSW goes right at the top of body */}
      <body className={cn("min-h-screen bg-background antialiased font-sans")}>
        <RegisterSW />

        <Providers>
          {children}
          <Toaster />
        </Providers>
      </body>
    </html>
  );
}
