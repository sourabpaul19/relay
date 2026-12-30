import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/email";
import { APP_PAGES } from "@/lib/appPages";

// Read at request time: a Docker image is built before its public address is known.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin", ...APP_PAGES.map((p) => `/${p}`)] },
    sitemap: `${appUrl()}/sitemap.xml`,
  };
}
