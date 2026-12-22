import { tdfMetadata } from "../../../lib/public-seo";
import type { Metadata } from "next";

import { RoadmapGuide } from "./roadmap-guide";

export const metadata: Metadata = {
  ...tdfMetadata("/roadmap/2027"),
  title: "Free Personalised Data Engineering Roadmap 2027 | The Data Foundry",
  description: "Build a free study plan from skill ratings and weekly time. Get topics, practice links and an optional eight-week project. Sign in free to save a PDF."
};

export default function Roadmap2027Page() {
  return <RoadmapGuide />;
}
