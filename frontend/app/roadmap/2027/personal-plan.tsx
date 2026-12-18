"use client";

import { useEffect, useRef, useState } from "react";
import { tracks, weeks } from "../../../lib/roadmap-2027";
import { derivePersonalPlan, emptyPersonalState, hoursOptions, parsePersonalState, PERSONAL_PLAN_KEY, questionSets, roles, skills, timelineOptions, type PersonalPlan, type PersonalState } from "../../../lib/roadmap-personal-plan";
import { personalPlanEvent } from "../../../lib/roadmap-personal-events";
import styles from "./personal-plan.module.css";

let currentVisit: { state: PersonalState; visit: boolean } | null = null;
let previewVisit: { entry: string; url: string; state: PersonalState } | null = null;
function clearVisitReturn() { previewVisit = null; }
export function rememberPersonalPlanReturn(entry: string) {
  previewVisit = currentVisit?.visit ? { entry, url: window.location.href, state: currentVisit.state } : null;
}

export function PersonalPlanBuilder({ onStart, onPlan }: { onStart: (track: number, week: number) => void; onPlan: (plan: PersonalPlan | null) => void }) {
  const [state, setState] = useState<PersonalState>(emptyPersonalState);
  const [storage, setStorage] = useState<"loading" | "device" | "visit">("loading");
  const heading = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef(false);
  const started = useRef(false);
  const readySent = useRef(false);
  const pendingReady = useRef(false);
  const { input, stage } = state;
  const plan = stage === "result" && state.committed ? derivePersonalPlan(state.committed) : null;
  useEffect(() => {
    let next = emptyPersonalState();
    const returning = previewVisit?.entry === window.history.state?.tdfRoadmap2027Entry && previewVisit?.url === window.location.href ? previewVisit : null;
    previewVisit = null;
    try { next = returning?.state ?? parsePersonalState(window.localStorage.getItem(PERSONAL_PLAN_KEY)); setStorage(returning ? "visit" : "device"); currentVisit = { state: next, visit: Boolean(returning) }; }
    catch { next = returning?.state ?? next; setStorage("visit"); currentVisit = { state: next, visit: true }; }
    window.addEventListener("pagehide", clearVisitReturn, { once: true });
    setState(next);
    onPlan(next.committed ? derivePersonalPlan(next.committed) : null);
    return () => window.removeEventListener("pagehide", clearVisitReturn);
  }, [onPlan]);
  useEffect(() => {
    if (focusNext.current) { focusNext.current = false; heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView({ block: "start" }); }
    if (stage === "result" && pendingReady.current && !readySent.current) { readySent.current = true; personalPlanEvent("plan_ready"); }
    pendingReady.current = false;
  }, [stage]);
  function commit(next: PersonalState, focus = false) {
    focusNext.current = focus;
    setState(next);
    onPlan(next.committed ? derivePersonalPlan(next.committed) : null);
    try { window.localStorage.setItem(PERSONAL_PLAN_KEY, JSON.stringify(next)); setStorage("device"); currentVisit = { state: next, visit: false }; }
    catch { setStorage("visit"); currentVisit = { state: next, visit: true }; }
  }
  function reset() {
    const next = emptyPersonalState();
    setState(next); onPlan(null); focusNext.current = true;
    try { window.localStorage.removeItem(PERSONAL_PLAN_KEY); setStorage("device"); currentVisit = { state: next, visit: false }; } catch { setStorage("visit"); currentVisit = { state: next, visit: true }; }
  }
  function manual() { document.getElementById("manual-plan")?.focus(); document.getElementById("manual-plan")?.scrollIntoView({ block: "start" }); }

  return <section className={styles.card} aria-labelledby="personal-plan-title">
    <p className={styles.tag}>Optional · about 3 minutes · no login</p>
    <h2 id="personal-plan-title" ref={heading} tabIndex={-1} style={{ scrollMarginTop: "7rem" }}>{stage === "intro" ? "Personalise my roadmap" : stage === "preferences" ? "Make room for your starting point." : stage === "questions" ? "Try three small engineering decisions." : "Your starting point. Your pace."}</h2>
    {stage === "intro" ? <div className={styles.intro}><div><p>Choose your background, time and focus. Try three new fictional cases, then get a free plan with reasons and a first practice action.</p><p className={styles.muted}>No résumé, name or contact details. Answers stay in this browser. This guides practice; it does not certify skills or predict a job.</p></div><button disabled={storage === "loading"} className={styles.primary} onClick={() => { if (!started.current) { started.current = true; personalPlanEvent("assessment_start"); } commit({ ...state, stage: "preferences" }, true); }}>Personalise my roadmap →</button></div> : null}
    {state.committed && stage !== "result" && <p className={styles.notice}>Previewing changes. Your previous plan remains saved until you create the updated plan. Cancel to restore it.</p>}
    {stage === "preferences" && <form onSubmit={event => { event.preventDefault(); commit({ ...state, stage: "questions" }, true); }}>
      <div className={styles.grid}>
        <label className={styles.field}>My background<select value={input.background} onChange={e => commit({ ...state, input: { ...input, background: Number(e.target.value) } })}>{tracks.map(([name], i) => <option key={name} value={i}>{name}</option>)}</select></label>
        <label className={styles.field}>My target role / focus<select value={input.role} onChange={e => commit({ ...state, input: { ...input, role: Number(e.target.value) } })}>{roles.map((name, i) => <option key={name} value={i}>{name}</option>)}</select></label>
        <label className={styles.field}>Hours I can practise each week<select value={input.hours} onChange={e => commit({ ...state, input: { ...input, hours: Number(e.target.value) } })}>{hoursOptions.map(n => <option key={n} value={n}>{n ? `${n} hours / week` : "Not sure — pace manually"}</option>)}</select></label>
        <label className={styles.field}>My target timeline<select value={input.timeline} onChange={e => commit({ ...state, input: { ...input, timeline: Number(e.target.value) } })}>{timelineOptions.map(n => <option key={n} value={n}>{n ? `${n} weeks` : "No target yet"}</option>)}</select></label>
      </div>
      <fieldset><legend>Skills I have used — self-reported, optional</legend><div className={styles.checks}>{skills.map((skill, i) => <label key={skill}><input type="checkbox" checked={input.skills.includes(i)} onChange={() => commit({ ...state, input: { ...input, skills: input.skills.includes(i) ? input.skills.filter(s => s !== i) : [...input.skills, i] } })} />{skill}</label>)}</div></fieldset>
      <p className={styles.muted}>Timeline means a practice target, not a deadline or a promise of employment. All eight project blocks remain available.</p>
      <button className={styles.primary} type="submit">Try the three cases →</button>
    </form>}
    {stage === "questions" && <form onSubmit={event => { event.preventDefault(); if (input.answers.some(a => a === null)) return; pendingReady.current = true; commit({ ...state, stage: "result", committed: { ...input, skills: [...input.skills], answers: [...input.answers] } }, true); }}>
      {state.committed && <p className={styles.notice}>You have seen feedback. Further attempts are guided practice, not a fresh skill assessment.</p>}
      <p>Use these new cases, separate from the 8 PM challenge below. Choose one option each. “I haven’t tried this yet” is useful too. Explanations follow your choices.</p>
      {questionSets[input.variant].map((q, i) => <fieldset key={`${input.variant}-${i}`}><legend>{i + 1}. {q.prompt}</legend>{q.options.map((option, j) => <label className={styles.option} key={option}><input type="radio" name={`case-${i}`} checked={input.answers[i] === j} onChange={() => { const answers = [...input.answers]; answers[i] = j; commit({ ...state, input: { ...input, answers } }); }} />{option}</label>)}</fieldset>)}
      <p id="case-required" className={styles.muted}>Choose one response for all three cases to create your plan.</p>
      <button className={styles.primary} type="submit" disabled={input.answers.some(a => a === null)} aria-describedby="case-required">{state.committed ? "Apply updated plan →" : "Create my free plan →"}</button>
    </form>}
    {plan && <>
      <p>{tracks[input.background][0]} · {plan.role} · {input.hours ? `${input.hours} hours per week` : "manual pace"}. This is a suggested practice order based on your selections, not a score.</p>
      <div className={styles.notice}><p>{plan.firstReason}</p><h3>First action: Week {plan.startWeek + 1} — {weeks[plan.startWeek][1]}</h3><p>{plan.startWeek === 0 ? "Download tracking.csv, mark the delivered IDs by hand, then query before and after repeating the final row." : `Review this week’s local task and its kit. Work through Weeks 1–${plan.startWeek} first if their inputs are not ready; every week remains in your plan.`}</p><button className={styles.primary} onClick={() => { personalPlanEvent("practice_open", { week: plan.startWeek }); onStart(input.background, plan.startWeek); }}>Open my first practice step →</button><p><strong>Keep this evidence:</strong> {plan.evidence}</p><p><strong>For your target:</strong> {plan.targetEvidence}</p><p className={styles.muted}>Free local project first. Optional related labs use their own inputs and account rules. The existing Premium investigation preview remains optional after Week 1’s practice.</p></div>
      <div className={styles.result}><div><h3>What to practise first — and why</h3><ol>{plan.priorities.map(p => <li key={p.gap}><strong>{p.title} · project Week {p.week + 1}{p.needed ? " · practise" : " · verify in code"}</strong><p>{p.reason}</p></li>)}</ol><p className={styles.muted}>First gap wins: duplicate or no SQL → Week 1; visibility → Week 2; no Python → Week 3; recovery → Week 5 then 6. When these are clear, your target selects a proof task. A correct choice shows recognition only. All weeks remain.</p></div>
        <aside className={styles.pace} aria-label="Estimated practice pace"><strong>{plan.duration ? `About ${plan.duration} weeks at your pace` : "Set your own pace"}</strong><p>{plan.totalHours} initial budget hours: four per project block, split across your available sessions. This is a planning assumption, not observed completion time. Add time for deeper tests and adjust after your first session.</p><p className={styles.notice}>{!plan.duration || !input.timeline ? "Use one evidence item per session and revisit your pace after practice." : plan.tight ? `Your ${input.timeline}-week target is tighter than this estimate. Keep your weekly hours realistic and extend the target; don’t skip the evidence.` : `Your ${input.timeline}-week target leaves room for review. Take longer if the evidence isn’t ready.`}</p><div className={styles.blocks}>{plan.blocks.map(b => <div key={b.week}><span>Project Week {b.week + 1} · {b.hours}h</span><span>{b.targetWeek ? `Target by week ${b.targetWeek}` : "Manual target"}</span></div>)}</div></aside>
      </div>
      <details className={styles.feedback}><summary>Review the reasoning behind my case choices</summary>{questionSets[input.variant].map((q, i) => <div key={q.gap}><h3>Case {i + 1} · {input.answers[i] === q.correct ? "Reasoning supported" : "Practise this judgment"}</h3><p>{q.reason}</p></div>)}<p className={styles.muted}>These are finite fictional checks, not proof of mastery. No TDF attempt, result or certificate was created.</p></details>
    </>}
    <div className={styles.actions}>
      {state.committed && stage !== "result" && <button onClick={() => commit({ ...state, stage: "result", input: { ...state.committed!, skills: [...state.committed!.skills], answers: [...state.committed!.answers] } }, true)}>Cancel changes — keep previous plan</button>}
      {stage !== "intro" && stage !== "preferences" && <button onClick={() => commit({ ...state, stage: "preferences" }, true)}>Edit my choices</button>}
      {stage === "result" && <button onClick={() => commit({ ...state, stage: "questions", input: { ...input, variant: (input.variant + 1) % questionSets.length, answers: [null, null, null] } }, true)}>Retake with different cases</button>}
      <button onClick={manual}>{stage === "intro" ? "Skip — choose my path manually ↓" : "Use the manual plan ↓"}</button>
      {stage !== "intro" && <button onClick={reset}>Reset personalisation</button>}
    </div>
    <p className={styles.muted} role="status">{storage === "loading" ? "Checking browser storage…" : storage === "visit" ? "Browser storage is unavailable. Your choices work for this visit. Print your finished plan to keep it." : "Saved only in this browser on this site. Other devices and domains keep separate choices."} Reset clears only these choices, preserving project checklists. Optional usage events mark button actions only; answers and skill selections are never sent.</p>
  </section>;
}
