import catalog from "../data/roadmap-study-catalog.json";

export const STUDY_PLAN_KEY = "tdf:roadmap-study-plan:2027:v2";
export const studyHours = [0, 2, 4, 5, 10, 15, 20] as const;
export const studyTargets = [0, 2, 4, 8, 12, 24, 52] as const;
export const studyGoals = ["First data engineering role", "Reporting & analytics", "Reliable data pipelines", "Platform & system design"] as const;
export const ratingNames = { weak: "Weak — I need examples", comfortable: "Comfortable — routine tasks alone", strong: "Strong — unfamiliar tasks and explaining mistakes" } as const;
export type Rating = keyof typeof ratingNames;
export const studySkills = ["sql", "python", "modelling", "pyspark", "orchestration", "cloud", "design"] as const;
export type StudySkill = typeof studySkills[number];
export type StudyInput = { background: number; goal: number; hours: number; target: number; ratings: Record<StudySkill, Rating | ""> };
export type StudyState = { version: 2; screen: "goals" | "ratings" | "result"; input: StudyInput; committed: StudyInput | null };
export type StudyItem = { id: string; title: string; href: string; isFree: boolean; topic: string };
export const studyDefinitions = {
  sql: { name: "SQL", topics: "Filters, grouping, NULLs and joins → CTEs, windows, dates and debugging", output: "Save your query, its result and one mistake you can explain.", project: "Project step 1: count delivered IDs before and after an exact replay.", week: 0, theory: "SQL Interview Handbook — 120 Questions", freeTitle: "SQLBolt: grouping and aggregates", freeHref: "https://sqlbolt.com/lesson/select_queries_with_aggregates", hours: { weak: 20, comfortable: 15, strong: 10 } },
  python: { name: "Python & files", topics: "Lists and dictionaries, CSV parsing, missing fields, reject logs and replay-safe keys", output: "Save a CSV loader and a reject log; reconcile accepted + rejected rows.", project: "Project step 3: load both hubs and retain source filenames.", week: 2, theory: "Python Interview Handbook — 120 Questions", freeTitle: "Helsinki Python: reading files", freeHref: "https://programming-25.mooc.fi/part-6/1-reading-files/", hours: { weak: 20, comfortable: 15, strong: 10 } },
  modelling: { name: "Data modelling", topics: "Fact grain, keys, dimensions, event time versus first visibility, historical corrections", output: "Save a grain diagram and two named cutoff queries.", project: "Project step 2: compare the later report with the original dispatch decision.", week: 1, theory: "Data Warehousing and Data Modeling Interview Guide", freeTitle: "Kimball: declaring the grain", freeHref: "https://www.kimballgroup.com/2008/11/fact-tables/", hours: { weak: 15, comfortable: 10, strong: 8 } },
  pyspark: { name: "Spark / PySpark", topics: "DataFrames, exact replay versus conflicts, joins, shuffles, partitions and small files", output: "Save an exact-retry test and a conflicting-revision test. Explain when local SQL is enough.", project: "Project step 4: review a retry and reject an unsafe assumption.", week: 3, theory: "Spark Interview Handbook — 120 Questions", freeTitle: "Apache Spark: DataFrame quickstart", freeHref: "https://spark.apache.org/docs/latest/api/python/getting_started/quickstart_df.html", hours: { weak: 20, comfortable: 15, strong: 10 } },
  orchestration: { name: "Airflow & recovery", topics: "Dependencies, schedules, missing versus empty inputs, retries, backfills and reconciliation", output: "Save a receipt log and recovery runbook; a second retry must preserve keys.", project: "Project steps 5–6: compare missing and header-only B, then recover B with step 2/3 evidence.", week: 4, theory: "Airflow Interview Handbook", freeTitle: "Airflow: first workflow", freeHref: "https://airflow.apache.org/docs/apache-airflow/stable/tutorial/fundamentals.html", hours: { weak: 15, comfortable: 10, strong: 8 } },
  cloud: { name: "Cloud foundations", topics: "Object storage, partition layout, permissions, cost and observability; AWS examples", output: "Draw a storage/compute boundary and a least-privilege access plan. No paid cloud setup required.", project: "Use your local hub files to explain a storage layout; keep the project local.", week: 4, theory: "AWS Services for Data Engineers", freeTitle: "AWS: object key organisation", freeHref: "https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-keys.html", hours: { weak: 15, comfortable: 10, strong: 8 } },
  design: { name: "Design & portfolio", topics: "Full versus partial rebuild, data quality, trade-offs, architecture and a reproducible walkthrough", output: "Save identical outputs plus rows read, a runnable README and one honest project explanation.", project: "Project steps 7–8: compare repairs and defend the evidence.", week: 6, theory: "Data Engineering Systems Bible", freeTitle: "Azure architecture: big data", freeHref: "https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/big-data", hours: { weak: 15, comfortable: 10, strong: 8 } }
} as const;

export const emptyStudyState = (): StudyState => ({ version: 2, screen: "goals", input: { background: 0, goal: 0, hours: 10, target: 0, ratings: { sql: "", python: "", modelling: "", pyspark: "", orchestration: "", cloud: "", design: "" } }, committed: null });
function parseInput(value: unknown): StudyInput | null {
  if (!value || typeof value !== "object") return null;
  const i = value as StudyInput;
  if (!Number.isInteger(i.background) || i.background < 0 || i.background > 2 || !Number.isInteger(i.goal) || i.goal < 0 || i.goal > 3 || !studyHours.includes(i.hours as 0) || !studyTargets.includes(i.target as 0) || !i.ratings || typeof i.ratings !== "object") return null;
  if (!studySkills.every(k => ["", "weak", "comfortable", "strong"].includes(i.ratings[k]))) return null;
  return { background: i.background, goal: i.goal, hours: i.hours, target: i.target, ratings: Object.fromEntries(studySkills.map(k => [k, i.ratings[k]])) as StudyInput["ratings"] };
}
export function completeStudyInput(i: StudyInput): boolean { return studySkills.every(k => i.ratings[k] !== ""); }
export function parseStudyState(raw: string | null): StudyState {
  try {
    const value = JSON.parse(raw ?? "null");
    if (!value || value.version !== 2 || !["goals", "ratings", "result"].includes(value.screen)) return emptyStudyState();
    const input = parseInput(value.input); if (!input) return emptyStudyState();
    const previous = parseInput(value.committed); const committed = previous && completeStudyInput(previous) ? previous : null;
    return { version: 2, input, committed, screen: value.screen === "result" && !committed ? "ratings" : value.screen };
  } catch { return emptyStudyState(); }
}
export function studyItems(skill: StudySkill, rating: Rating): StudyItem[] {
  if (skill === "sql") return catalog.sql[rating];
  const rows = catalog[skill]; return rows.slice(0, rating === "strong" ? Math.min(5, rows.length) : rating === "comfortable" ? Math.min(8, rows.length) : rows.length);
}
export function deriveStudyPlan(input: StudyInput) {
  if (!completeStudyInput(input)) throw new Error("Choose a rating for every skill.");
  let elapsed = 0;
  const stages = studySkills.map(skill => {
    const rating = input.ratings[skill] as Rating, definition = studyDefinitions[skill], hours = definition.hours[rating];
    const startHour = elapsed; elapsed += hours;
    const parts = skill === "sql" ? rating === "strong" ? [3, 5, 2] : rating === "comfortable" ? [5, 7, 3] : [7, 9, 4] : [Math.round(hours * .4), Math.round(hours * .4), hours - 2 * Math.round(hours * .4)];
    return { skill, rating, ...definition, freeHref: skill === "sql" && rating === "strong" ? "https://www.postgresql.org/docs/current/tutorial-window.html" : definition.freeHref, freeTitle: skill === "sql" && rating === "strong" ? "PostgreSQL: window functions" : definition.freeTitle, hours, startHour, endHour: elapsed, study: parts[0], practice: parts[1], review: parts[2], questions: studyItems(skill, rating), startWeek: input.hours ? Math.floor(startHour / input.hours) + 1 : null, endWeek: input.hours ? Math.ceil(elapsed / input.hours) : null };
  });
  const duration = input.hours ? Math.ceil(elapsed / input.hours) : null;
  const calendar = duration ? Array.from({ length: duration }, (_, n) => ({ week: n + 1, stages: stages.flatMap(s => { const hours = Math.max(0, Math.min(s.endHour, (n + 1) * input.hours) - Math.max(s.startHour, n * input.hours)); return hours ? [{ name: s.name, hours }] : []; }) })) : [];
  const evidence = ["First role: save a runnable query/script and a README another learner can follow.", "Support background: add a symptom, receipt/alert and recovery walkthrough, separating team work from your local demo.", "Working engineer: add an exact-replay/conflict test or benchmark, and explain the assumption you rejected."][input.background];
  const focus = ["Build broad foundations and a small reproducible project before interview review.", "Emphasise reporting grain, historical dimensions and cutoff-query correctness in later blocks.", "Emphasise idempotency, receipt alerts and recovery evidence in later blocks.", "Emphasise architecture trade-offs, cost boundaries and full/partial rebuild evidence in later blocks."][input.goal];
  return { stages, totalHours: elapsed, duration, calendar, input, evidence, focus, tight: Boolean(duration && input.target && duration > input.target), sqlCount: stages[0].questions.length };
}
export type StudyPlan = ReturnType<typeof deriveStudyPlan>;
