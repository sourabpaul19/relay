// The square brand mark, drawn as an image for browser tabs and phone home screens. Follows NEXT_PUBLIC_APP_NAME.
import { ImageResponse } from "next/og";
import { APP_NAME } from "./brand";

export const BRAND_GRADIENT = "linear-gradient(135deg, #0f8a63, #17c0a0)";

export function brandIcon(px: number, rounded: boolean) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
          background: BRAND_GRADIENT, color: "#fff", fontSize: px * 0.66, fontWeight: 700, borderRadius: rounded ? px * 0.24 : 0,
        }}
      >
        {APP_NAME.slice(0, 1)}
      </div>
    ),
    { width: px, height: px }
  );
}
