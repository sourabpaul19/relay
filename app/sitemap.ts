import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/email";

export const dynamic = "force-dynamic"; // see robots.ts

export default function sitemap(): MetadataRoute.Sitemap {
  const at = appUrl();
  return [
    { url: `${at}/`, priority: 1 },
    { url: `${at}/signup`, priority: 0.8 },
    { url: `${at}/login`, priority: 0.5 },
    { url: `${at}/privacy`, priority: 0.2 },
    { url: `${at}/terms`, priority: 0.2 },
  ];
}
