import type { ReactNode } from "react";
import { tdfMetadata } from "../../lib/public-seo";

export const metadata = tdfMetadata("/roadmap");

export default function RoadmapLayout({ children }: { children: ReactNode }) {
  return children;
}
