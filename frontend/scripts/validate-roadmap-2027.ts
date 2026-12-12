import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { files, focus, kits, labs, tracks, weeks } from "../lib/roadmap-2027";
import { parseRoadmap2027State, ROADMAP_2027_KEY, roadmap2027Link } from "../lib/roadmap-2027-state";

let checks = 0;
function check(name: string, test: () => void) { test(); checks++; console.log(`PASS ${name}`); }
const csv = (name: keyof typeof files) => files[name].split("\n").slice(1).map(row => row.split(","));

check("tracking duplicate completion changes row count, not delivery count", () => {
  const completed = csv("tracking.csv").filter(row => row[1] === "delivered");
  assert.equal(completed.length, 3); assert.equal(new Set(completed.map(row => row[0])).size, 2);
});
check("late update changes report3→4 while dispatch stays2", () => {
  const rows = csv("dispatch.csv");
  const counts = (rows: string[][]) => [rows.filter(row => row[1] < "20:00").length, rows.filter(row => row[1] < "20:00" && row[2] < "20:00").length];
  assert.deepEqual(counts(rows.slice(0, 3)), [3, 2]); assert.deepEqual(counts(rows), [4, 2]);
});
for (const [name, content] of Object.entries(files)) {
  check(`download bytes preserve fictional ${name}`, () => assert.equal(readFileSync(resolve("public/roadmap-2027", name), "utf8"), content + "\n"));
}
check("all8 weeks have reachable local files and existing optional lab contracts", () => {
  assert.equal(weeks.length, 8); assert.equal(kits.length, 8);
  for (let i = 0; i < 8; i++) { assert.ok(labs[weeks[i][4]][2]); for (const name of kits[i].slice(1)) assert.ok(Object.hasOwn(files, name)); }
  assert.match(kits[1][0], /Begin with rows A–C\. Add D/);
});
check("24 distinct weekly focus prompts preserve three different paths", () => {
  assert.equal(tracks.length, 3); assert.equal(new Set(focus.flat()).size, 24);
});
check("per-track selections and checked IDs round-trip without Core history keys", () => {
  const saved = { track: 1, done: ["0-0-0", "1-7-2", "2-4-1"], last: [2, 7, 4] };
  assert.deepEqual(parseRoadmap2027State(JSON.stringify(saved)), saved);
  assert.equal(ROADMAP_2027_KEY, "tdf:de-roadmap:2027:v1");
});
for (const raw of [null, "{", "null", "false", "[]", '"text"']) {
  check(`empty/corrupt state remains usable: ${raw}`, () => assert.deepEqual(parseRoadmap2027State(raw), { track: 0, done: [], last: [0, 0, 0] }));
}
check("untrusted state rejects invalid tracks, task IDs, duplicate IDs and out-of-range weeks", () => {
  assert.deepEqual(parseRoadmap2027State(JSON.stringify({track: 99, done: ["0-0-0", "0-0-0", "3-0-0", "0-8-0", "0-0-3", 1, "auth"], last: [8, -1, 1.5]})), {track:0,done:["0-0-0"],last:[0,0,0]});
});
check("no synthetic acquisition tags on direct lab handoff", () => {
  assert.equal(roadmap2027Link("/labs/sql?lab=sql-coding-06-running-total-by-date", ""), "/labs/sql?lab=sql-coding-06-running-total-by-date");
});
check("original YouTube attribution survives without replacing the lab selector", () => {
  const url = new URL(roadmap2027Link("/labs/sql?lab=sql-coding-06-running-total-by-date", "?utm_source=youtube&utm_medium=pinned_comment&utm_campaign=de_roadmap_2027&utm_content=video-123&private=not-carried&path=support"), "https://example.test");
  assert.equal(url.searchParams.get("utm_source"), "youtube"); assert.equal(url.searchParams.get("utm_medium"), "pinned_comment"); assert.equal(url.searchParams.get("utm_campaign"), "de_roadmap_2027"); assert.equal(url.searchParams.get("utm_content"), "video-123");
  assert.equal(url.searchParams.get("lab"), "sql-coding-06-running-total-by-date"); assert.equal(url.searchParams.has("private"), false); assert.equal(url.searchParams.has("path"), false);
});
check("printed guide links retain path/week plus existing attribution", () => {
  const url = new URL(roadmap2027Link("/roadmap/2027?path=support#week-2", "?utm_source=staff_qa"), "https://example.test");
  assert.equal(url.searchParams.get("path"), "support"); assert.equal(url.hash, "#week-2"); assert.equal(url.searchParams.get("utm_source"), "staff_qa");
});
console.log(JSON.stringify({checks, failed:0, scope:"Local data/download/state/attribution controls; browser/print/provider evidence separate"}));
