import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { discoveryOrigin } from "../lib/public-seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = discoveryOrigin((await headers()).get("host"));
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: origin + "/sitemap.xml"
  };
}
