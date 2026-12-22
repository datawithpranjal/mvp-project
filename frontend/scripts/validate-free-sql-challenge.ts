import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
import { SQL_DAYS, challengeDay, CHALLENGE_KEY, ChallengeStore, guestOwner, memberOwner, unavailableOwner, emptyProgress, parseProgress, homeDay, ownsDisplayedSample, type ChallengeOwner } from "../lib/free-sql-challenge";
import { getScenarios } from "../lib/scenarios";
async function main() {
 const require = createRequire(import.meta.url), factory = require("sql.js");
 const SQL = await factory({ locateFile: (f: string) => require.resolve(`sql.js/dist/${f}`) });
 require.cache[require.resolve("sql.js")]!.exports = () => Promise.resolve(SQL);
 const { validateSqlOutput, BrowserSqlError } = require("../lib/browser-sql");
 let checks = 0;
 function check(name: string, fn: () => void) { fn(); checks++; console.log("PASS", name); }
 let owner: ChallengeOwner = guestOwner(), failRead = false, failWrite = false, writes = 0;
 const bytes = new Map<string, string>();
 const storage = () => ({ getItem(k: string) { if (failRead) throw Error("read denied"); return bytes.get(k) ?? null; }, setItem(k: string, v: string) { if (failWrite) throw Error("write denied"); writes++; bytes.set(k, v); } });
 const make = () => new ChallengeStore(() => owner, storage, () => {}), store = make(); store.refresh();
 check("fresh/open is unfinished and reload resumes without a match", () => { assert.equal(homeDay(store.getSnapshot().progress), 1); store.update(1, "open"); const reload = make(); reload.refresh(); assert.deepEqual(reload.getSnapshot().progress.opened, [1]); assert.deepEqual(reload.getSnapshot().progress.matched, []); });
 check("match advances home; edit retires match; no day time gates", () => { store.update(1, "match"); assert.equal(homeDay(store.getSnapshot().progress), 2); store.update(1, "edit"); assert.equal(homeDay(store.getSnapshot().progress), 1); store.update(3, "open"); assert.equal(homeDay(store.getSnapshot().progress), 3); });
 check("each active member and guest has separate reload-safe progress", () => {
  owner = memberOwner("fixture-a", "session-a"); store.refresh(); assert.deepEqual(store.getSnapshot().progress.opened, []); store.update(2, "open"); store.update(2, "match"); const reload = make(); reload.refresh(); assert.deepEqual(reload.getSnapshot().progress.matched, [2]);
  owner = memberOwner("fixture-b", "session-b"); store.refresh(); assert.deepEqual(store.getSnapshot().progress.matched, []); store.update(3, "open"); owner = memberOwner("fixture-a", "session-a-refreshed"); store.refresh(); assert.deepEqual(store.getSnapshot().progress.matched, [2]); owner = guestOwner(); store.refresh(); assert.deepEqual(store.getSnapshot().progress.opened, [1, 3]);
 });
 check("stale callback on account switch cannot credit new account", () => { owner = memberOwner("fixture-c", "session-c"); store.update(1, "match"); assert.deepEqual(store.getSnapshot().progress.matched, []); });
 check("ambiguous auth has empty visit-only progress, not guest data", () => { owner = unavailableOwner(); store.refresh(); assert(!store.getSnapshot().persistent); assert.deepEqual(store.getSnapshot().progress.opened, []); store.update(1, "open"); });
 check("read/write denial preserves a usable isolated visit", () => { failRead = true; owner = memberOwner("fixture-d", "session-d"); store.refresh(); store.update(3, "open"); assert(!store.getSnapshot().persistent); assert.equal(homeDay(store.getSnapshot().progress), 3); failRead = false; owner = guestOwner(); store.refresh(); failWrite = true; store.update(2, "open"); assert(!store.getSnapshot().persistent); store.storageChanged(null); assert.equal(store.getSnapshot().progress.current, 2); failWrite = false; });
 check("two-tab refresh never echoes writes/ping-pongs", () => { const a = make(), b = make(); a.refresh(); b.refresh(); a.update(2, "open"); const before = writes; for (let i = 0; i < 30; i++) { b.storageChanged(`${CHALLENGE_KEY}:guest`); a.storageChanged(`${CHALLENGE_KEY}:guest`); } assert.equal(writes, before); });
 check("persisted payload has only version/day metadata; old draft keys untouched", () => { for (const [key, raw] of bytes) { assert(key.startsWith(CHALLENGE_KEY + ":")); assert(!key.includes("session-")); assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ["current", "matched", "opened", "version"]); assert(!/SELECT|email|token|fixture/.test(raw)); } });
 check("corrupt, extra-field, invalid-day or old-version state fails closed", () => { for (const raw of ["invalid", '{"version":2}', JSON.stringify({ ...emptyProgress(), sql: "SELECT 1" }), JSON.stringify({ ...emptyProgress(), opened: [4] })]) assert.deepEqual(parseProgress(raw), emptyProgress()); });
 const scope = { answer: "same", revision: 4, ownerEpoch: 2, ownerToken: "fixture", scenario: {} };
 check("only current displayed answer/owner/revision can qualify, not pending", () => { assert(ownsDisplayedSample(scope, scope, false)); assert(!ownsDisplayedSample(scope, scope, true)); assert(!ownsDisplayedSample(null, scope, false)); for (const change of [{ answer: "edited" }, { revision: 5 }, { ownerEpoch: 3 }, { ownerToken: null }, { scenario: {} }]) assert(!ownsDisplayedSample(scope, { ...scope, ...change }, false)); });
 const source = fs.readFileSync("components/scenarios/ScenarioWorkspace.tsx", "utf8"), ast = ts.createSourceFile("workspace.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
 let run: ts.FunctionDeclaration | undefined;
 function walk(n: ts.Node) { if (ts.isFunctionDeclaration(n) && n.name?.text === "runSampleCheck") run = n; ts.forEachChild(n, walk); } walk(ast); assert(run);
 const compiled = ts.transpile(run.getText(ast), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS });
 let nav: ts.FunctionDeclaration | undefined;
 function navWalk(n: ts.Node) { if (ts.isFunctionDeclaration(n) && n.name?.text === "saveBeforeChallengeNavigation") nav = n; ts.forEachChild(n, navWalk); } navWalk(ast); assert(nav);
 check("navigation flush is dirty-only, same-owner, same revision, local-only and newer-tab safe", () => {
  const dirty = { slug: "fixture", token: null, userId: null, epoch: 0, revision: 1, answer: "edited SQL", baseSavedAt: "original" };
  let saved = { draftAnswer: "original SQL", draftSavedAt: "original" }, localWrites = 0;
  const c: any = { challengeDirtyEdit: { current: null }, persistenceReady: true, hydratedScenarioSlug: "fixture", scenario: { slug: "fixture" }, authEpoch: 0, getAuthToken: () => null, getCurrentUser: () => null, sqlEditorRevision: { current: 1 }, answer: "edited SQL", getScenarioProgress: () => saved, saveScenarioDraft: () => localWrites++, interviewAnswer: "", selectedDiagnosisId: "" };
  vm.createContext(c); vm.runInContext(ts.transpile(nav!.getText(ast), { target: ts.ScriptTarget.ES2022 }), c);
  c.saveBeforeChallengeNavigation(); assert.equal(localWrites, 0);
  c.challengeDirtyEdit.current = { ...dirty }; c.saveBeforeChallengeNavigation(); assert.equal(localWrites, 1);
  for (const newer of [{ draftAnswer: "other-tab", draftSavedAt: "newer" }, { draftAnswer: "edited SQL", draftSavedAt: "saved" }]) { saved = newer; c.challengeDirtyEdit.current = { ...dirty }; c.saveBeforeChallengeNavigation(); assert.equal(localWrites, 1); }
  saved = { draftAnswer: "original SQL", draftSavedAt: "original" };
  for (const stale of [{ ...dirty, token: "other-owner" }, { ...dirty, epoch: 2 }, { ...dirty, revision: 8 }, { ...dirty, slug: "other-route" }]) { c.challengeDirtyEdit.current = stale; c.saveBeforeChallengeNavigation(); assert.equal(localWrites, 1); }
 });

 for (const day of SQL_DAYS) {
  const item = getScenarios().find(s => s.id === day.id)!; assert.equal(challengeDay(item), day); assert(item.isFree); assert.equal(item.slug, day.slug);
  let result: any = null, error: any = null, runs = 0;
  const context: any = { scenario: item, sqlDay: day, getAuthToken: () => null, readAttemptScope: () => null, recoveryEnabled: false, canRunPyspark: false, canRunSql: true, isValidationChecking: false, answer: item.brokenCode, sqlEditorRevision: { current: 1 }, authEpoch: 0, sqlSampleRun: { current: null }, activeScenarioRef: { current: item.slug }, sendUsageEvent: () => runs++, setIsSqlSampleChecking: () => {}, setSqlSampleResult: (x: any) => { result = x; }, setSqlSampleError: (x: any) => { error = x; }, setSqlExecution: () => {}, setDraftMessage: () => {}, validateSqlOutput, BrowserSqlError };
  vm.createContext(context); vm.runInContext(compiled, context); await context.runSampleCheck(); assert.equal(result.result.passed, false); assert.equal(runs, 1);
  // Only the printed public target rows, as a finite presentation control.
  const expected = result.result.expected;
  context.answer = expected.rows.map((row: any[]) => "SELECT " + row.map((v, i) => `${v === null ? "NULL" : typeof v === "string" ? "'" + v.replaceAll("'", "''") + "'" : v} AS ${expected.columns[i]}`).join(", ")).join(" UNION ALL ");
  await context.runSampleCheck(); assert(result.result.passed); assert.equal(runs, 2);
  context.answer = "SELECT FROM"; await context.runSampleCheck(); assert.equal(result, null); assert.equal(error.kind, "query_error");
  let release: (v: any) => void = () => {}; context.validateSqlOutput = () => new Promise(resolve => { release = resolve; }); context.answer = item.brokenCode;
  const pending = context.runSampleCheck(); const n = runs; await context.runSampleCheck(); assert.equal(runs, n); context.sqlEditorRevision.current++; context.sqlSampleRun.current = null; release({ passed: true, actual: {}, expected: {} }); await pending; assert.equal(result, null);
  checks++; console.log("PASS", day.id, "actual sample handler/real SQLite: mismatch, finite match, syntax recovery, duplicate guard, stale edit");
 }
 console.log(JSON.stringify({ checks, scope: "Local real SQLite, actual extracted handler and owner/store controls. Not a browser/live account/submission check." }));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
