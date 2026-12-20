"use client";
import { sendUsageEvent } from "./usage";
import catalog from "../data/roadmap-study-catalog.json";
import type { StudyItem } from "./roadmap-study-plan";

const allowed = [catalog.introSql,...catalog.sql.weak, ...catalog.sql.comfortable, ...catalog.sql.strong, ...catalog.python, ...catalog.modelling, ...catalog.pyspark, ...catalog.orchestration, ...catalog.cloud, ...catalog.design];
export function studyPlanEvent(stage: "plan_start" | "plan_ready" | "practice_open" | "theory_open", item?: StudyItem) {
  try {
    if (stage === "practice_open" && (!item || !allowed.some(q => q.id === item.id && q.href === item.href))) return;
    const metadata: Record<string, string | boolean> = { surface: "roadmap_study_plan", flow_version: "study_plan_v2", stage, content_id: item?.id ?? "roadmap_2027" };
    if (stage === "practice_open") { const url = new URL(item!.href, "https://datawithpranjal.com"); metadata.content_id = url.searchParams.get("lab") ?? url.searchParams.get("case") ?? url.pathname.split("/").pop()!; metadata.destination = item!.href; metadata.practice_kind = "question"; }
    if (stage === "theory_open") metadata.destination = "https://topmate.io/pranjal_patidar/2015371";
    const host = window.location.hostname;
    metadata.origin_label = ["datawithpranjal.com", "www.datawithpranjal.com"].includes(host) ? "com" : host === "thedatafoundry.in" ? "in" : "unknown";
    if (new URLSearchParams(window.location.search).get("utm_source") === "staff_qa") metadata.qa = true;
    sendUsageEvent(stage === "plan_ready" ? "content_view" : "primary_cta_clicked", { pageUrl: "/roadmap/2027", metadata });
  } catch { /* Study and practice remain usable without analytics. */ }
}
