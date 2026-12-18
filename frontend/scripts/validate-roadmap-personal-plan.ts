import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { derivePersonalPlan, emptyPersonalState, parsePersonalState, PERSONAL_PLAN_KEY, questionSets } from "../lib/roadmap-personal-plan";

let checks = 0;
function check(name: string, work: () => void) { work(); checks++; console.log(`PASS ${name}`); }
const input = (overrides = {}) => ({ ...emptyPersonalState().input, skills: [0, 1], answers: [1, 2, 0], ...overrides });
for (const variant of [0, 1]) {
  const right = questionSets[variant].map(q => q.correct);
  for (const background of [0, 1, 2]) {
    const base = input({ variant, background, answers: right });
    check(`first-gap routing, background${background}, bank${variant}`, () => {
      assert.equal(derivePersonalPlan({ ...base, answers: [3, 3, 3] }).startWeek, 0);
      assert.equal(derivePersonalPlan({ ...base, skills: [1] }).startWeek, 0);
      assert.equal(derivePersonalPlan({ ...base, answers: [right[0], 3, right[2]] }).startWeek, 1);
      assert.equal(derivePersonalPlan({ ...base, skills: [0], answers: [right[0], right[1], 3] }).startWeek, 2);
      assert.equal(derivePersonalPlan({ ...base, answers: [right[0], right[1], 3] }).startWeek, 4);
      assert.equal(derivePersonalPlan({ ...base, role: 0 }).startWeek, 1);
      assert.equal(derivePersonalPlan({ ...base, role: 1 }).startWeek, 3);
      assert.equal(derivePersonalPlan({ ...base, role: 2 }).startWeek, 4);
      assert.equal(derivePersonalPlan({ ...base, role: 3 }).startWeek, 6);
      assert.equal(derivePersonalPlan({ ...base, role: 4 }).startWeek, 0);
    });
  }
}
check("no confident profile averages away a duplicate miss", () => {
  const p = derivePersonalPlan(input({ background: 2, role: 3, skills: [0,1,2,3], answers: [3,2,0] }));
  assert.equal(p.startWeek,0); assert.match(p.firstReason,/Case D/); assert.match(p.evidence,/counts/);
});
check("target evidence remains distinct even when the same gap wins", () => {
  const a=derivePersonalPlan(input({ answers:[3,3,3],role:0 })),b=derivePersonalPlan(input({ answers:[3,3,3],role:3 }));
  assert.equal(a.startWeek,b.startWeek);assert.notEqual(a.targetEvidence,b.targetEvidence);
});
check("every offered skill changes visible advice without bypassing first-gap rules", () => {
  const baseline=derivePersonalPlan(input({skills:[],answers:[3,3,3]}));
  for(const skill of [0,1,2,3]) {
    const changed=derivePersonalPlan(input({skills:[skill],answers:[3,3,3]}));
    assert.equal(changed.startWeek,0);
    assert.notDeepEqual(changed.priorities,baseline.priorities);
  }
});
check("pace exposes shortfall and preserves all8 units", () => {
  const p=derivePersonalPlan(input({hours:2,timeline:2}));assert.equal(p.duration,16);assert(p.tight);assert.equal(p.blocks.length,8);assert.equal(p.blocks.at(-1)?.targetWeek,16);
  assert.equal(derivePersonalPlan(input({hours:4,timeline:8})).duration,8);
  const manual=derivePersonalPlan(input({hours:0,timeline:0}));assert.equal(manual.duration,null);assert(manual.blocks.every(b=>b.targetWeek===null));
});
check("retake bank uses three different unseen prompts, no preselection", () => {
  assert.equal(new Set(questionSets.flat().map(q=>q.prompt)).size,6);
  assert.deepEqual(emptyPersonalState().input.answers,[null,null,null]);
});
for (const raw of [null,"{","null","[]",JSON.stringify({version:1,stage:"result",input:{...input(),hours:-4}}),JSON.stringify({version:99})]) check(`invalid storage fails closed ${raw}`,()=>assert.deepEqual(parsePersonalState(raw),emptyPersonalState()));
check("partial answers cannot resurrect a stale result", () => {
  const p=parsePersonalState(JSON.stringify({version:1,stage:"result",input:input(),committed:input({answers:[null,2,0]})}));assert.equal(p.stage,"questions");assert.equal(p.committed,null);
});
check("committed result and draft remain separate, unknown fields stripped", () => {
  const p=parsePersonalState(JSON.stringify({version:1,stage:"preferences",input:input({hours:2,email:"discard"}),committed:input(),token:"discard"}));
  assert.equal(p.input.hours,2);assert.equal(p.committed?.hours,6);assert(!JSON.stringify(p).includes("discard"));assert.equal(PERSONAL_PLAN_KEY,"tdf:roadmap-personal-plan:2027:v1");
});
check("no API/auth/payment/tracker or private module imported by planner", () => {
  const source=readFileSync("lib/roadmap-personal-plan.ts","utf8");assert(!/import |fetch\(|sendUsage|localStorage|location/.test(source));
});
console.log(JSON.stringify({pass:checks,failed:0,scope:"Local routing/pace/schema contracts; rendered state and instrumentation tested separately"}));
