// Local practice guidance, not a hiring assessment or a market-demand ranking.
export const PERSONAL_PLAN_KEY = "tdf:roadmap-personal-plan:2027:v1";
export const roles = ["Reporting & analytics", "Data pipelines", "Operations & reliability", "Data platform design", "Still exploring"] as const;
export const skills = ["SQL", "Python", "Data modelling", "Operations & recovery"] as const;
export const hoursOptions = [0, 2, 4, 6, 10, 15, 20] as const;
export const timelineOptions = [0, 2, 4, 8, 12, 24] as const;
type Gap = "grain" | "visibility" | "recovery";
export type AppliedQuestion = { gap: Gap; prompt: string; options: readonly string[]; correct: number; reason: string };
export const questionSets: readonly (readonly AppliedQuestion[])[] = [
  [
    { gap: "grain", prompt: "A receipt for parcel K is delivered twice with the same event ID and payload. The report counts completed parcels. What should a retry do?", options: ["Add another completed parcel", "Keep one event and one completed parcel", "Delete every event for K", "I haven’t tried this yet"], correct: 1, reason: "An exact replay is not a new delivery. Use a stable event key, then count at the parcel grain. A conflicting payload needs a separate check." },
    { gap: "visibility", prompt: "A parcel was delivered at 6:54 PM. Dispatch first received it at 7:06 PM. Replaying a 7 PM decision, which statement is defensible?", options: ["Dispatch knew it at 7 PM because delivery was earlier", "Remove it from every report", "A later report may include it; the 7 PM replay must exclude it", "I haven’t tried this yet"], correct: 2, reason: "Event time and first visibility differ. Reconstruct the decision from information available by its cutoff; keep late arrivals for later reporting." },
    { gap: "recovery", prompt: "Hub N’s load wrote rows, then stopped before saving its success marker. Hub M already succeeded. What is the safest next step?", options: ["Inspect N’s keys and receipt, recover N idempotently, then reconcile and test a second retry", "Replay both hubs and append every row", "Mark N successful because the process restarted", "I haven’t tried this yet"], correct: 0, reason: "A missing success marker does not prove no rows were written. Inspect the committed state, recover only the affected batch and reconcile keys and counts. Verify a second retry leaves the stored keys unchanged before declaring success." }
  ],
  [
    { gap: "grain", prompt: "A courier sends event R twice after a timeout. Both copies have the same parcel, status and event ID. Which test protects the delivery total?", options: ["The second run adds zero unique deliveries", "The second run doubles the total", "The second run removes the parcel", "I haven’t tried this yet"], correct: 0, reason: "An exact replay must leave the unique delivery total unchanged. Compare keys as well as counts, and test conflicting revisions separately." },
    { gap: "visibility", prompt: "An order completed at 9:58 AM but entered the system at 10:04 AM. You are auditing the 10 AM operational decision. What should you retain?", options: ["Only the completion timestamp", "Only the file name", "Both completion and first-visible timestamps, with a 10 AM visibility cutoff", "I haven’t tried this yet"], correct: 2, reason: "Both timestamps let you separate what happened from what could be known then. Later visibility must not silently rewrite the original decision." },
    { gap: "recovery", prompt: "A retry dashboard is green, but yesterday’s failed batch may already have written half its rows. What evidence is still needed?", options: ["A screenshot of the green dashboard", "Reconcile the batch’s expected keys and accepted/rejected rows; verify a second retry leaves keys unchanged", "Restart all jobs until the count rises", "I haven’t tried this yet"], correct: 1, reason: "Process health alone does not verify data recovery. Reconcile the affected batch and repeat it to show no missing or duplicated keys." }
  ]
];

export type PersonalInput = { background: number; role: number; hours: number; timeline: number; skills: number[]; variant: number; answers: (number | null)[] };
export type PersonalState = { version: 1; stage: "intro" | "preferences" | "questions" | "result"; input: PersonalInput; committed: PersonalInput | null };
export const emptyPersonalState = (): PersonalState => ({ version: 1, stage: "intro", committed: null, input: { background: 0, role: 0, hours: 6, timeline: 12, skills: [], variant: 0, answers: [null, null, null] } });
const integer = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && Number(v) >= min && Number(v) <= max;

export function parsePersonalState(raw: string | null): PersonalState {
  const empty = emptyPersonalState();
  try {
    const s = JSON.parse(raw ?? "null");
    if (!s || s.version !== 1 || !["intro", "preferences", "questions", "result"].includes(s.stage)) return empty;
    const i = s.input;
    if (!i || !integer(i.background, 0, 2) || !integer(i.role, 0, 4) || !hoursOptions.includes(i.hours) || !timelineOptions.includes(i.timeline) || !integer(i.variant, 0, 1) || !Array.isArray(i.skills) || !i.skills.every((n: unknown) => integer(n, 0, 3)) || !Array.isArray(i.answers) || i.answers.length !== 3 || !i.answers.every((n: unknown) => n === null || integer(n, 0, 3))) return empty;
    const input: PersonalInput = { background: i.background, role: i.role, hours: i.hours, timeline: i.timeline, skills: [...new Set<number>(i.skills)], variant: i.variant, answers: [...i.answers] };
    let committed: PersonalInput | null = null;
    if (s.committed) {
      // Run the same allowlist on the committed snapshot; discard unknown fields.
      const parsed = parsePersonalState(JSON.stringify({ version: 1, stage: "questions", input: s.committed }));
      if (parsed.input.answers.every(a => a !== null)) committed = parsed.input;
    }
    return { version: 1, stage: s.stage === "result" && !committed ? "questions" : s.stage, input, committed };
  } catch { return empty; }
}

export function derivePersonalPlan(input: PersonalInput) {
  const questions = questionSets[input.variant];
  const d = input.answers[0] === questions[0].correct;
  const v = input.answers[1] === questions[1].correct;
  const r = input.answers[2] === questions[2].correct;
  const sql = input.skills.includes(0), python = input.skills.includes(1);
  const priorities = [
    { gap: "grain", title: "Define a row before counting", week: 0, demonstrated: d, needed: !d || !sql, reason: `${d ? "Case D recognised an exact retry." : "Case D was missed or uncertain."} ${sql ? "You selected SQL experience; test it with replayed rows." : "You did not select usable SQL, so start with IDs by hand, then a query."}` },
    { gap: "visibility", title: "Separate event time from visibility", week: 1, demonstrated: v, needed: !v, reason: `${v ? "Case V recognised the original visibility cutoff." : "Case V was missed or uncertain: a later report must not rewrite what was known then."} ${input.skills.includes(2) ? "You selected modelling experience: challenge an existing model with a late-arrival test." : "Without modelling experience selected, sketch the two timelines before writing queries."} Keep both timestamps and two named queries.` },
    { gap: "ingestion", title: "Keep ingestion and rejects traceable", week: 2, demonstrated: python, needed: !python, reason: `${python ? "You selected Python experience; this is self-report, not observed work." : "You did not select usable Python. Practise loading files and tracing rejected rows."} Reconcile five input rows, four accepted and one reject before deduplication.` },
    { gap: "recovery", title: "Prove recovery with data", week: 4, demonstrated: r, needed: !r, reason: `${r ? "Case R recognised inspection before safe recovery." : "Case R was missed or uncertain."} ${input.skills.includes(3) ? "You selected operations experience: turn an incident walkthrough into a receipt and reconciliation test." : "Without recovery experience selected, begin with a small receipt log and contrasting alerts."} Start with Week 5 receipts: missing B differs from header-only B. Then Week 6 needs Week 2 decision IDs and Week 3 keys before retrying B twice.` }
  ];
  const gap = priorities.find(p => p.needed);
  const proofWeeks = [1, 3, 4, 6, 0];
  const proofEvidence = ["Save two cutoff queries and the IDs visible at the original decision.", "Save separate exact-retry and conflicting-revision tests.", "Save receipt alerts, then a Week 6 recovery log with unchanged keys and dispatch IDs.", "Save identical full/partial repair outputs and the rows each strategy reads.", "Save before-and-after counts and the delivery key that explains them."];
  const startWeek = gap?.week ?? proofWeeks[input.role];
  const evidence = gap?.gap === "grain" ? "Save both counts and the delivery key that explains them. Keep the optional answer closed until both runs." : gap?.gap === "visibility" ? "Save two queries: report 3→4, original decision 2→2, with their IDs." : gap?.gap === "ingestion" ? "Save the input filename, four accepted rows and one traceable blank-ID rejection." : gap?.gap === "recovery" ? "Save missing/header-only receipt logs first. For Week 6, retain Week 2 dispatch IDs and Week 3 keys; retry B twice and compare keys, rejects and original decision IDs." : proofEvidence[input.role];
  const totalHours = 32;
  const duration = input.hours ? Math.ceil(totalHours / input.hours) : null;
  const blocks = Array.from({ length: 8 }, (_, week) => ({ week, hours: 4, targetWeek: input.hours ? Math.ceil((week + 1) * 4 / input.hours) : null }));
  return { priorities, totalHours, duration, blocks, requestedTimeline: input.timeline, tight: Boolean(duration && input.timeline && duration > input.timeline), startWeek, evidence, role: roles[input.role], hours: input.hours, background: input.background, firstReason: gap ? gap.reason : `The three cases show recognition and you selected SQL/Python. Your ${roles[input.role].toLowerCase()} focus selects a proof task; demonstrate it in code.`, targetEvidence: proofEvidence[input.role] };
}

export type PersonalPlan = ReturnType<typeof derivePersonalPlan>;
