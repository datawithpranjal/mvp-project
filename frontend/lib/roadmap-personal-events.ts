"use client";
import { labs } from "./roadmap-2027";
import { sendUsageEvent } from "./usage";

export type PersonalStage = "assessment_start" | "plan_ready" | "practice_open" | "premium_preview_open";
export function personalPlanEvent(stage: PersonalStage, practice?: { week: number } | { lab: number }) {
  try {
    let destination: string | undefined;
    let contentId = "roadmap_2027";
    let kind: string | undefined;
    if (stage === "practice_open") {
      if (practice && "week" in practice && Number.isInteger(practice.week) && practice.week >= 0 && practice.week < 8) {
        destination = `/roadmap/2027#week-${practice.week + 1}`;
        contentId = `roadmap_2027_week_${practice.week + 1}`;
        kind = "project_week";
      } else if (practice && "lab" in practice && Number.isInteger(practice.lab) && labs[practice.lab]) {
        const url = new URL(`/labs/${labs[practice.lab][2]}`, "https://datawithpranjal.com");
        const id = url.searchParams.get("lab");
        // Generic cloud catalogues don't identify a selected exercise.
        if (!id) return;
        destination = url.pathname + url.search;
        contentId = id;
        kind = "lab";
      } else return;
    }
    if (stage === "premium_preview_open") destination = "/scenarios/revenue-drop-new-successful-status";
    const host = window.location.hostname;
    const metadata: Record<string, string | boolean> = {
      surface: "roadmap_assessment", flow_version: "personalized_v1", stage, content_id: contentId,
      origin_label: ["datawithpranjal.com", "www.datawithpranjal.com"].includes(host) ? "com" : host === "thedatafoundry.in" ? "in" : "unknown"
    };
    if (destination) metadata.destination = destination;
    if (kind) metadata.practice_kind = kind;
    if (new URLSearchParams(window.location.search).get("utm_source") === "staff_qa") metadata.qa = true;
    // No final video/campaign pin exists yet: omit attribution from feature sends
    // rather than accepting arbitrary query values. Existing handoff tags remain.
    sendUsageEvent(stage === "plan_ready" ? "content_view" : "primary_cta_clicked", { pageUrl: "/roadmap/2027", metadata });
  } catch { /* Analytics cannot block the free plan or practice. */ }
}
