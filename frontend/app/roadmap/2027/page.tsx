import type { Metadata } from "next";

import { RoadmapGuide } from "./roadmap-guide";

export const metadata: Metadata = {
  title: "Free Personalised Data Engineering Roadmap 2027 | The Data Foundry",
  description: "Build a free study plan from skill ratings and weekly time. Get topics, practice links and an optional eight-week project. No quiz or login."
};

export default function Roadmap2027Page() {
  return <RoadmapGuide />;
}
