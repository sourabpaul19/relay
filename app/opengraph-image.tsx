// The preview picture shown when a link to the site is shared (WhatsApp, LinkedIn, …).
import { ImageResponse } from "next/og";
import { APP_NAME } from "@/lib/brand";
import { BRAND_GRADIENT } from "@/lib/brandImage";

export const alt = `${APP_NAME}: WhatsApp CRM for small businesses and agencies`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 90, background: "#f6f7f9", color: "#0f172a" }}>
        <div style={{ display: "flex", alignItems: "center", fontSize: 56, fontWeight: 700 }}>
          <div style={{ width: 96, height: 96, marginRight: 28, borderRadius: 24, display: "flex", alignItems: "center", justifyContent: "center", background: BRAND_GRADIENT, color: "#fff", fontSize: 62 }}>
            {APP_NAME.slice(0, 1)}
          </div>
          {APP_NAME}
        </div>
        <div style={{ marginTop: 48, fontSize: 72, fontWeight: 700, lineHeight: 1.15, letterSpacing: -2 }}>WhatsApp CRM for small businesses and agencies</div>
        <div style={{ marginTop: 32, fontSize: 34, color: "#586174" }}>Shared inbox, sales pipeline, broadcasts and automations</div>
      </div>
    ),
    size
  );
}
