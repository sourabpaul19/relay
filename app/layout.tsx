import { appUrl } from "@/lib/email";
import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import { APP_NAME } from "@/lib/brand";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: `${APP_NAME}: WhatsApp CRM for small businesses and agencies`, template: `%s · ${APP_NAME}` },
  description: "Shared WhatsApp inbox, sales pipeline, broadcasts and automations for small businesses and agencies. Built on the official WhatsApp Business API.",
  metadataBase: new URL(appUrl()),
  openGraph: { type: "website", siteName: APP_NAME },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0f14" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme is set before paint by THEME_SCRIPT, so the server markup can't match it.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
