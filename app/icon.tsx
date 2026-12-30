import { brandIcon } from "@/lib/brandImage";

// Also served as /favicon.ico (see next.config.mjs). Search engines want a multiple of 48.
export const size = { width: 96, height: 96 };
export const contentType = "image/png";

export default function Icon() {
  return brandIcon(size.width, true);
}
