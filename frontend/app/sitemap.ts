import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { discoveryOrigin, PERSONAL_ORIGIN, publicPages } from "../lib/public-seo";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = discoveryOrigin((await headers()).get("host"));
  const paths = origin === PERSONAL_ORIGIN ? ["/"] : publicPages;
  return paths.map((path) => ({ url: origin + path }));
}
