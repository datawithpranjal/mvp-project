import type { Metadata } from "next";

import { RoadmapGuide } from "./roadmap-guide";

export const metadata: Metadata = {
  title: "Data Engineering Roadmap 2027 | The Data Foundry",
  description: "One fictional delivery project, eight weeks of local practice, and three paths. No account required."
};

export default function Roadmap2027Page() {
  return <RoadmapGuide />;
}
