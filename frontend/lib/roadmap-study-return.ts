import { createRoadmapStorageGate } from "./roadmap-storage";
import { emptyStudyState, parseStudyState, STUDY_PLAN_KEY, type StudyState } from "./roadmap-study-plan";

export type StudyStorageBaseline = { readonly known: false } | { readonly known: true; readonly raw: string | null };
export type StudyVisit = { state: StudyState; visit: boolean; baseline: StudyStorageBaseline };
type StudyRead = { ok: true; raw: string | null } | { ok: false };

// Track only successful reads/mutations. A failed save must not replace the
// baseline used to recognize an unchanged device record on a matched return.
export function createStudyReturnStorage() {
  const gate = createRoadmapStorageGate(STUDY_PLAN_KEY);
  let baseline: StudyStorageBaseline = { known: false };
  return {
    get readable() { return gate.readable; },
    get baseline() { return baseline; },
    read(previous?: StudyStorageBaseline): StudyRead {
      const result = gate.read();
      if (result.ok) baseline = { known: true, raw: result.raw };
      else if (!baseline.known && previous) baseline = previous;
      return result;
    },
    write(raw: string): boolean {
      const saved = gate.write(raw);
      if (saved) baseline = { known: true, raw };
      return saved;
    },
    remove(): boolean {
      const removed = gate.remove();
      if (removed) baseline = { known: true, raw: null };
      return removed;
    }
  };
}

// The caller supplies only an exact history-entry/URL match. This function
// never writes: changed/deleted device bytes win, unchanged bytes retain a
// failed-save visit. A known absent record is distinct from an unknown read.
export function reconcileStudyReturn(read: StudyRead, matched: StudyVisit | null): {
  state: StudyState; visit: boolean; storage: "device" | "visit" | "unreadable";
} {
  if (!read.ok) return { state: matched?.state ?? emptyStudyState(), visit: true, storage: "unreadable" };
  if (matched?.visit && matched.baseline.known && matched.baseline.raw === read.raw) {
    return { state: matched.state, visit: true, storage: "visit" };
  }
  return { state: parseStudyState(read.raw), visit: false, storage: "device" };
}
