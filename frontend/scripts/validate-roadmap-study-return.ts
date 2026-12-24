import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createStudyReturnStorage, reconcileStudyReturn, type StudyVisit, type StudyStorageBaseline } from "../lib/roadmap-study-return";
import { deriveStudyPlan, emptyStudyState, STUDY_PLAN_KEY, studySkills, type StudyState } from "../lib/roadmap-study-plan";

const data = new Map<string, string>();
const ops: string[] = [];
let readDenied = false, writeDenied = false, removeDenied = false;
const store = {
  getItem(key: string) { ops.push("get:" + key); if (readDenied) throw Error("read denied"); return data.get(key) ?? null; },
  setItem(key: string, raw: string) { ops.push("set:" + key); if (writeDenied) throw Error("write denied"); data.set(key, raw); },
  removeItem(key: string) { ops.push("remove:" + key); if (removeDenied) throw Error("remove denied"); data.delete(key); }
};
Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: store } });
const state = (hours: number): StudyState => {
  const result = emptyStudyState();
  result.screen = "result"; result.input.hours = hours;
  for (const skill of studySkills) result.input.ratings[skill] = "comfortable";
  result.committed = { ...result.input, ratings: { ...result.input.ratings } };
  return result;
};
const temporary = state(2), prior = state(4), newer = state(5);
const raw = (s: StudyState) => JSON.stringify(s);
let checks = 0;
function check(name: string, fn: () => void) { data.clear(); ops.length = 0; readDenied = writeDenied = removeDenied = false; fn(); checks++; console.log("PASS " + name); }
function failedVisit(initial: string | null, temp = temporary) {
  if (initial !== null) data.set(STUDY_PLAN_KEY, initial);
  const gate = createStudyReturnStorage(); assert(gate.read().ok);
  writeDenied = true; assert(!gate.write(raw(temp)));
  return { gate, snapshot: { state: temp, visit: true, baseline: gate.baseline } satisfies StudyVisit };
}
function back(snapshot: StudyVisit) {
  const gate = createStudyReturnStorage(); const read = gate.read(snapshot.baseline);
  const result = reconcileStudyReturn(read, snapshot);
  return { gate, result };
}

check("known empty + failed save retains 2h/43-week plan without writeback", () => {
  const { snapshot } = failedVisit(null); ops.length = 0;
  const { result } = back(snapshot);
  assert.equal(result.state, temporary); assert.equal(result.storage, "visit"); assert(result.visit);
  assert.equal(deriveStudyPlan(result.state.committed!).duration, 43);
  assert.equal(deriveStudyPlan(result.state.committed!).stages[0].questions.find(q => q.isFree)?.id, "sql-coding-012");
  assert.deepEqual(ops, ["get:" + STUDY_PLAN_KEY]); assert(!data.has(STUDY_PLAN_KEY));
});
check("unchanged prior raw bytes keep the unsaved visit", () => {
  const { snapshot } = failedVisit(raw(prior)); ops.length = 0;
  assert.equal(back(snapshot).result.state, temporary); assert.equal(data.get(STUDY_PLAN_KEY), raw(prior));
  assert.deepEqual(ops, ["get:" + STUDY_PLAN_KEY]);
});
check("latest successful save, not original read, is the failed-save baseline", () => {
  const gate = createStudyReturnStorage(); gate.read(); assert(gate.write(raw(prior)));
  writeDenied = true; assert(!gate.write(raw(temporary)));
  assert.deepEqual(gate.baseline, { known: true, raw: raw(prior) });
  const snapshot: StudyVisit = { state: temporary, visit: true, baseline: gate.baseline };
  assert.equal(back(snapshot).result.state, temporary);
  data.set(STUDY_PLAN_KEY, raw(newer)); assert.equal(back(snapshot).result.state.input.hours, 5);
});
check("changed current bytes win without auto-flushing temporary edits", () => {
  const { snapshot } = failedVisit(raw(prior)); data.set(STUDY_PLAN_KEY, raw(newer)); ops.length = 0;
  const { result } = back(snapshot); assert.equal(result.state.input.hours, 5); assert.equal(result.storage, "device"); assert(!result.visit);
  assert.deepEqual(ops, ["get:" + STUDY_PLAN_KEY]); assert.equal(data.get(STUDY_PLAN_KEY), raw(newer));
});
check("deletion relative to a nonempty baseline wins", () => {
  const { snapshot } = failedVisit(raw(prior)); data.delete(STUDY_PLAN_KEY); ops.length = 0;
  const { result } = back(snapshot); assert.deepEqual(result.state, emptyStudyState()); assert.equal(result.storage, "device"); assert(!result.visit);
  assert.deepEqual(ops, ["get:" + STUDY_PLAN_KEY]);
});
check("different bytes with equivalent parsed state are still a device change", () => {
  const { snapshot } = failedVisit(raw(prior)); data.set(STUDY_PLAN_KEY, JSON.stringify(prior, null, 2));
  const { result } = back(snapshot); assert.equal(result.state.input.hours, 4); assert.equal(result.storage, "device");
});
check("unknown is not known-empty when reads recover", () => {
  readDenied = true; const gate = createStudyReturnStorage(); assert(!gate.read().ok); assert.deepEqual(gate.baseline, { known: false });
  const snapshot: StudyVisit = { state: temporary, visit: true, baseline: gate.baseline };
  readDenied = false; assert.deepEqual(back(snapshot).result.state, emptyStudyState());
});
check("unreadable matched return keeps memory and zero mutation protection", () => {
  data.set(STUDY_PLAN_KEY, raw(prior)); readDenied = true; const gate = createStudyReturnStorage(); assert(!gate.read().ok);
  const snapshot: StudyVisit = { state: temporary, visit: true, baseline: gate.baseline };
  ops.length = 0; const returned = back(snapshot); assert.equal(returned.result.state, temporary); assert.equal(returned.result.storage, "unreadable");
  assert(!returned.gate.write(raw(temporary))); assert(!returned.gate.remove());
  assert.deepEqual(ops, ["get:" + STUDY_PLAN_KEY]); assert.equal(data.get(STUDY_PLAN_KEY), raw(prior));
});
check("known baseline survives unreadable matched hops without authorizing writes", () => {
  const { snapshot } = failedVisit(raw(prior)); readDenied = true;
  const returned = back(snapshot); assert.deepEqual(returned.gate.baseline, snapshot.baseline); assert(!returned.gate.write("blank"));
  const next: StudyVisit = { state: returned.result.state, visit: true, baseline: returned.gate.baseline };
  readDenied = false; assert.equal(back(next).result.state, temporary);
});
check("fresh reload ignores any unsupplied visit snapshot", () => {
  failedVisit(null); const gate = createStudyReturnStorage(); ops.length = 0;
  assert.deepEqual(reconcileStudyReturn(gate.read(), null).state, emptyStudyState()); assert.deepEqual(ops, ["get:" + STUDY_PLAN_KEY]);
  data.set(STUDY_PLAN_KEY, raw(newer)); assert.equal(reconcileStudyReturn(gate.read(), null).state.input.hours, 5);
});
check("healthy saves and resets update the last successful baseline only", () => {
  const gate = createStudyReturnStorage(); assert(!gate.write("loading")); assert(!gate.remove()); gate.read();
  assert(gate.write(raw(prior))); assert.deepEqual(gate.baseline, { known: true, raw: raw(prior) });
  removeDenied = true; assert(!gate.remove()); assert.deepEqual(gate.baseline, { known: true, raw: raw(prior) });
  removeDenied = false; assert(gate.remove()); assert.deepEqual(gate.baseline, { known: true, raw: null });
  writeDenied = true; assert(!gate.write(raw(temporary)));
  assert.equal(back({ state: temporary, visit: true, baseline: gate.baseline }).result.state, temporary);
});
check("successful visit does not override a fresh device read", () => {
  data.set(STUDY_PLAN_KEY, raw(prior)); const snapshot: StudyVisit = { state: temporary, visit: false, baseline: { known: true, raw: raw(prior) } };
  assert.equal(back(snapshot).result.state.input.hours, 4);
});
check("a failed reread cannot downgrade a newer known baseline", () => {
  const gate = createStudyReturnStorage(); gate.read(); gate.write(raw(newer)); readDenied = true;
  gate.read({ known: false }); assert.deepEqual(gate.baseline, { known: true, raw: raw(newer) });
});

// Execute the actual capture functions with synthetic history/location objects.
// This is unit evidence, not a browser or visible-focus observation.
const component = readFileSync("app/roadmap/2027/personal-plan.tsx", "utf8");
const ast = ts.createSourceFile("personal-plan.tsx", component, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function functionText(name: string) {
  const node = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert(node, name); return node.getText(ast);
}
const captureCode = ts.transpileModule(functionText("rememberPersonalPlanReturn") + "\n" + functionText("rememberPracticeReturn"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
check("actual practice and Preview capture functions carry visit + baseline and opener metadata", () => {
  const { snapshot } = failedVisit(null);
  const fakeWindow = { location: { href: "https://example.test/roadmap/2027" }, history: { state: {}, replaceState(value: unknown) { this.state = value as {}; } }, crypto: { randomUUID: () => "entry-A" } };
  const factory = new Function("window", "initial", "exports", "let currentVisit=initial,previewVisit=null,projectReturn=null;\n" + captureCode + "\nreturn {rememberPersonalPlanReturn,rememberPracticeReturn,snapshot:()=>previewVisit};");
  const actual = factory(fakeWindow, snapshot, {});
  actual.rememberPersonalPlanReturn("entry-preview"); const preview = actual.snapshot(); assert.deepEqual(preview.baseline, { known: true, raw: null }); assert(preview.visit); assert.equal(preview.entry, "entry-preview");
  assert.equal(back(preview).result.state, temporary);
  actual.rememberPracticeReturn("study-first", { track: 0, done: ["0-0-0"], last: [0, 0, 0] }, false);
  const practice = actual.snapshot(); assert.equal(practice.focus, "study-first"); assert.equal(practice.entry, "entry-A"); assert.deepEqual(practice.baseline, { known: true, raw: null }); assert.equal(back(practice).result.state, temporary);
});
check("existing focus routine targets the retained opener in mocked layout", () => {
  const focusCode = ts.transpileModule(functionText("restoreMatchedStudyLink"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  class Details { open = false; parentElement = null; }
  const details = new Details(), frames = new Map<number, () => void>(); let id = 0, focuses = 0;
  const doc: any = { activeElement: null, getElementById: (key: string) => key === "study-first" ? link : null, querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 88 }) }) };
  let top = 20;
  const link = { parentElement: details, getBoundingClientRect: () => ({ top, bottom: top + 50 }), focus: () => { doc.activeElement = link; focuses++; }, scrollIntoView: () => { top = 300; } };
  const win = { innerHeight: 844, addEventListener() {}, removeEventListener() {} };
  const run = new Function("document", "window", "requestAnimationFrame", "cancelAnimationFrame", "HTMLDetailsElement", focusCode + ";return restoreMatchedStudyLink;")(doc, win, (f: () => void) => { frames.set(++id, f); return id; }, (n: number) => frames.delete(n), Details);
  run("study-first"); while (frames.size) { const [n, f] = frames.entries().next().value!; frames.delete(n); f(); }
  assert.equal(doc.activeElement, link); assert.equal(focuses, 1); assert(details.open); assert(top > 88);
});
console.log(JSON.stringify({ pass: checks, fail: 0, scope: "Actual v2 storage/reconciliation and capture functions; focus is mocked. Rendered 390px both-return proof remains with Meera." }));
