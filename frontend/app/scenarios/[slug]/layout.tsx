import type { ReactNode } from "react";
import { tdfMetadata } from "../../../lib/public-seo";
import { getScenarioBySlug } from "../../../lib/scenarios";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const scenario = getScenarioBySlug(slug);
  return scenario
    ? tdfMetadata(`/scenarios/${scenario.slug}`)
    : { robots: { index: false } };
}

export default function ScenarioLayout({ children }: { children: ReactNode }) {
  return children;
}
