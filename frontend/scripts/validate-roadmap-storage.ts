import assert from "node:assert/strict";
import { createRoadmapStorageGate } from "../lib/roadmap-storage";

const project = "tdf:de-roadmap:2027:v1", study = "tdf:roadmap-study-plan:2027:v2";
const data = new Map<string, string>([[project, "seeded-project"], [study, "seeded-study"]]);
const denied = new Set<string>();
const ops: { op: string; key: string }[] = [];
let writesDenied = false;
const store = {
  getItem(key: string) { ops.push({ op: "get", key }); if (denied.has(key)) throw Error("read denied"); return data.get(key) ?? null; },
  setItem(key: string, value: string) { ops.push({ op: "set", key }); if (writesDenied) throw Error("write denied"); data.set(key, value); },
  removeItem(key: string) { ops.push({ op: "remove", key }); if (writesDenied) throw Error("remove denied"); data.delete(key); }
};
Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: store } });
let count = 0;
function check(name: string, fn: () => void) { fn(); count++; console.log("PASS " + name); }
check("loading cannot mutate", () => { const g = createRoadmapStorageGate(project); ops.length = 0; assert(!g.write("blank")); assert(!g.remove()); assert.equal(ops.length, 0); });
for (const blocked of [[project], [study], [project, study]]) check("independent denied keys " + blocked.join(","), () => {
  denied.clear(); blocked.forEach(k => denied.add(k)); data.set(project, "seeded-project"); data.set(study, "seeded-study");
  const gates = new Map([project, study].map(k => [k, createRoadmapStorageGate(k)]));
  for (const [key, gate] of gates) { const r = gate.read(); assert.equal(r.ok, !denied.has(key)); }
  ops.length = 0;
  for (const stage of ["mount", "Next", "edit", "tick", "track", "week", "deep link", "practice Back", "Preview Back", "Reset"]) for (const [key, gate] of gates) {
    if (denied.has(key)) { assert(!gate.write(stage)); assert(!gate.remove()); }
    else assert(gate.write(stage));
  }
  for (const key of blocked) { assert.equal(data.get(key), key === project ? "seeded-project" : "seeded-study"); assert(!ops.some(o => o.key === key)); }
  for (const key of [project, study].filter(k => !blocked.includes(k))) assert(ops.some(o => o.key === key && o.op === "set"));
});
check("restored reads do not flush visit edits; reload reads newer device bytes", () => {
  denied.add(project); const visit = createRoadmapStorageGate(project); assert(!visit.read().ok); denied.clear(); data.set(project, "newer-device"); ops.length = 0;
  assert(!visit.write("stale-visit")); assert(!visit.remove()); assert.equal(ops.length, 0);
  const reload = createRoadmapStorageGate(project); assert.deepEqual(reload.read(), { ok: true, raw: "newer-device" }); assert(reload.write("explicit-new-edit")); assert.equal(data.get(project), "explicit-new-edit");
});
check("successful empty read enables healthy save and reset", () => { denied.clear(); data.delete(study); const g = createRoadmapStorageGate(study); assert.deepEqual(g.read(), { ok: true, raw: null }); assert(g.write("new")); assert(g.remove()); assert(!data.has(study)); });
check("write denial remains visit-only; healthy explicit retry works", () => { const g = createRoadmapStorageGate(project); g.read(); writesDenied = true; const before = data.get(project); assert(!g.write("failed")); assert(!g.remove()); assert.equal(data.get(project), before); writesDenied = false; assert(g.write("explicit-retry")); });
check("storage getter failure blocks all mutations", () => { Object.defineProperty(window, "localStorage", { configurable: true, get() { throw Error("getter denied"); } }); const g = createRoadmapStorageGate(study); assert(!g.read().ok); assert(!g.write("blank")); assert(!g.remove()); });
check("SSR has no storage access or mutation", () => { Reflect.deleteProperty(globalThis, "window"); const g = createRoadmapStorageGate(project); assert(!g.read().ok); assert(!g.write("blank")); assert(!g.remove()); });
console.log(JSON.stringify({ pass: count, fail: 0, scope: "Actual storage gate; route/action integration requires separate rendered evidence" }));
