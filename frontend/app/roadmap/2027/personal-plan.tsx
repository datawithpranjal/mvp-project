"use client";
import Link from "next/link";
import { StudyDownload } from "../../../components/study-download";
import { useEffect, useRef, useState } from "react";
import { tracks } from "../../../lib/roadmap-2027";
import type { Roadmap2027State } from "../../../lib/roadmap-2027-state";
import { roadmap2027Link } from "../../../lib/roadmap-2027-state";
import { derivePersonalPlan, parsePersonalState, PERSONAL_PLAN_KEY, type PersonalPlan } from "../../../lib/roadmap-personal-plan";
import { completeStudyInput, deriveStudyPlan, emptyStudyState, ratingNames, studyDefinitions, studyGoals, studyHours, studySkills, studyTargets, type StudyInput, type StudyItem, type StudyPlan, type StudyState } from "../../../lib/roadmap-study-plan";
import { studyPlanEvent } from "../../../lib/roadmap-study-events";
import styles from "./personal-plan.module.css";
import catalog from "../../../data/roadmap-study-catalog.json";
import { createStudyReturnStorage, reconcileStudyReturn, type StudyVisit } from "../../../lib/roadmap-study-return";

const topmate = "https://topmate.io/pranjal_patidar/2015371";
let currentVisit: StudyVisit | null = null;
let previewVisit: (StudyVisit & { entry: string; url: string; focus?: string }) | null = null;
let projectReturn: { entry: string; url: string; progress: Roadmap2027State; open: boolean } | null = null;
function clearReturn() { previewVisit = null; projectReturn = null; }
export function takeStudyProjectReturn() { const result = projectReturn?.entry === window.history.state?.tdfRoadmap2027Entry && projectReturn?.url === window.location.href ? projectReturn : null; projectReturn = null; return result; }
export function rememberPersonalPlanReturn(entry: string) { previewVisit = currentVisit?.visit ? { ...currentVisit, entry, url: window.location.href } : null; }
function rememberPracticeReturn(id: string, progress: Roadmap2027State, open: boolean) {
  const entry = window.crypto.randomUUID();
  window.history.replaceState({ ...window.history.state, tdfRoadmap2027Entry: entry }, "", window.location.href);
  projectReturn = { entry, url: window.location.href, progress: { ...progress, done: [...progress.done], last: [...progress.last] }, open };
  if (currentVisit) previewVisit = { ...currentVisit, entry, url: window.location.href, focus: id };
}

function restoreMatchedStudyLink(id: string) {
  let frame = 0, remaining = 24, stopped = false;
  const intentEvents = ["keydown", "pointerdown", "touchstart", "wheel"] as const;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    for (const event of intentEvents) window.removeEventListener(event, stop, true);
  };
  const settle = () => {
    if (stopped) return;
    const link = document.getElementById(id);
    if (link) {
      // Restore the matched disclosure before focusing its otherwise hidden link.
      for (let ancestor = link.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
      }
      const bounds = link.getBoundingClientRect();
      const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      if (document.activeElement !== link || bounds.top < header + 8 || bounds.bottom > window.innerHeight - 8) {
        link.focus({ preventScroll: true });
        link.scrollIntoView({ block: "center", behavior: "instant" });
      }
    }
    // Router fragment/project restoration can settle after the first paint.
    // Bound this to the matched return and stop immediately on learner intent.
    if (--remaining > 0) frame = requestAnimationFrame(settle);
    else stop();
  };
  for (const event of intentEvents) window.addEventListener(event, stop, { capture: true, passive: true });
  frame = requestAnimationFrame(settle);
  return stop;
}
function Resource({ item, search, remember }: { item: StudyItem; search: string; remember: (id: string) => void }) {
  const id = `study-${item.id}`;
  return <li><Link prefetch={false} id={id} href={roadmap2027Link(item.href, search)} onNavigate={() => { studyPlanEvent("practice_open", item); remember(id); }}>{item.title}</Link> <span className={styles.badge}>{item.isFree ? "Free" : "Premium"}</span></li>;
}
export function StudyPlanPrint({ plan }: { plan: StudyPlan }) {
  return <div><h2>My personalised study plan · v2</h2><p>{studyGoals[plan.input.goal]} · {plan.input.hours ? `${plan.input.hours}h/week; about ${plan.duration} weeks` : "Manual pace"} · {plan.totalHours} budget hours. Estimates, not deadlines or proof of skill.</p><p>{plan.evidence} {plan.focus}</p><p>First Free practice: <a href={plan.input.ratings.sql === "weak" ? catalog.introSql.href : plan.stages[0].questions.find(q => q.isFree)!.href}>{plan.input.ratings.sql === "weak" ? catalog.introSql.title : plan.stages[0].questions.find(q => q.isFree)!.title}</a>. For foundational SQL, read grouping examples and count IDs in tracking.csv before stretch work.</p><p>Project steps are separate from calendar weeks. Project work is included in these budgets, not added again. Free alternatives remain available; TDF Premium and optional Topmate materials are separate.</p>{plan.stages.map(stage => <article key={stage.skill}><h3>{stage.name} · {stage.hours}h · {stage.questions.length} linked TDF questions</h3><p>Study {stage.study}h / practise {stage.practice}h / review {stage.review}h. {stage.topics}</p><p>{stage.output} {stage.project}</p><p>Free study: <a href={stage.freeHref}>{stage.freeTitle}</a></p><ol>{stage.questions.map(q => <li key={q.id}><a href={q.href}>{q.title}</a> — {q.isFree ? "Free" : "Premium"}</li>)}</ol><p>Optional paid reference: {stage.theory}. <a href={topmate}>Sold separately on Topmate</a>; check your original order first. Not included with TDF Premium.</p></article>)}</div>;
}
export function PersonalPlanBuilder({ onStart, onPlan, onLegacy, projectState, answerOpen }: { projectState: Roadmap2027State; answerOpen: boolean; onStart: (track: number, week: number) => void; onPlan: (plan: StudyPlan | null) => void; onLegacy: (plan: PersonalPlan | null) => void }) {
  const [state, setState] = useState<StudyState>(emptyStudyState);
  const [storage, setStorage] = useState<"loading" | "device" | "visit" | "unreadable">("loading");
  const storageGate = useRef(createStudyReturnStorage());
  const [legacy, setLegacy] = useState<PersonalPlan | null>(null);
  const [search, setSearch] = useState("");
  const heading = useRef<HTMLHeadingElement>(null), focusNext = useRef(false), started = useRef(false), readySent = useRef(false), pendingReady = useRef(false);
  const { input, screen } = state;
  const plan = screen === "result" && state.committed ? deriveStudyPlan(state.committed) : null;
  const firstQuestion = plan ? plan.input.ratings.sql === "weak" ? catalog.introSql : plan.stages[0].questions.find(q => q.isFree)! : null;
  useEffect(() => {
    const returning = previewVisit?.entry === window.history.state?.tdfRoadmap2027Entry && previewVisit?.url === window.location.href ? previewVisit : null;
    previewVisit = null; let previous: PersonalPlan | null = null;
    const read = storageGate.current.read(returning?.baseline);
    const { state: next, visit, storage: loadedStorage } = reconcileStudyReturn(read, returning);
    // Legacy is independently read-only; its failure must not disable healthy v2.
    try { const old = parsePersonalState(window.localStorage.getItem(PERSONAL_PLAN_KEY)); previous = old.committed ? derivePersonalPlan(old.committed) : null; } catch { /* Leave an unreadable legacy record untouched. */ }
    setState(next); setLegacy(previous); setStorage(loadedStorage); setSearch(window.location.search); currentVisit = { state: next, visit, baseline: storageGate.current.baseline };
    onPlan(next.committed ? deriveStudyPlan(next.committed) : null); onLegacy(next.committed ? null : previous);
    const stopRestoring = returning?.focus ? restoreMatchedStudyLink(returning.focus) : () => {};
    window.addEventListener("pagehide", clearReturn); return () => { stopRestoring(); window.removeEventListener("pagehide", clearReturn); };
  }, [onPlan, onLegacy]);
  useEffect(() => { if (focusNext.current) { focusNext.current = false; heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView({ block: "start" }); } if (screen === "result" && pendingReady.current && !readySent.current) { readySent.current = true; studyPlanEvent("plan_ready"); } pendingReady.current = false; }, [screen]);
  function commit(next: StudyState, focus = false) {
    focusNext.current = focus; setState(next); onPlan(next.committed ? deriveStudyPlan(next.committed) : null); onLegacy(next.committed ? null : legacy);
    const persisted = storageGate.current.write(JSON.stringify(next));
    setStorage(!storageGate.current.readable ? "unreadable" : persisted ? "device" : "visit");
    currentVisit = { state: next, visit: !persisted, baseline: storageGate.current.baseline };
  }
  function reset() { const next = emptyStudyState(); setState(next); onPlan(null); onLegacy(legacy); focusNext.current = true; const persisted = storageGate.current.remove(); setStorage(!storageGate.current.readable ? "unreadable" : persisted ? "device" : "visit"); currentVisit = { state: next, visit: !persisted, baseline: storageGate.current.baseline }; }
  function manual() { document.getElementById("manual-plan")?.focus(); document.getElementById("manual-plan")?.scrollIntoView({ block: "start" }); }
  function edit(values: Partial<StudyInput>) { commit({ ...state, input: { ...input, ...values } }); }
  return <section className={styles.card} aria-labelledby="personal-plan-title">
    <p className={styles.tag}>Free plan · no sign-in to customise</p>
    <h2 id="personal-plan-title" ref={heading} tabIndex={-1} style={{ scrollMarginTop: "9rem" }}>{screen === "goals" ? "Build your free 2027 roadmap" : screen === "ratings" ? "How comfortable are you with each skill?" : "Your study plan, at your pace."}</h2>
    {!state.committed && legacy && <aside className={styles.notice}><strong>Your earlier project plan is preserved.</strong><p>Project step {legacy.startWeek + 1} · {legacy.role}. It remains saved until you explicitly build a replacement. Old quiz choices are not used as skill ratings.</p><button onClick={() => onStart(legacy.background, legacy.startWeek)}>Open my earlier project step</button></aside>}
    {state.committed && screen !== "result" && <p className={styles.notice}>Editing a draft. Your saved study plan is unchanged until Apply. Cancel restores it.</p>}
    {screen === "goals" && <form onSubmit={e => { e.preventDefault(); if (!started.current) { started.current = true; studyPlanEvent("plan_start"); } commit({ ...state, screen: "ratings" }, true); }}>
      <p>Step 1 of 2. Next, rate 7 skills for your weekly practice plan.</p>
      <div className={styles.grid}>
        <label className={styles.field}>Background / experience<select value={input.background} onChange={e => edit({ background: Number(e.target.value) })}>{tracks.map(([name], i) => <option key={name} value={i}>{name}</option>)}</select></label>
        <label className={styles.field}>My goal<select value={input.goal} onChange={e => edit({ goal: Number(e.target.value) })}>{studyGoals.map((name, i) => <option key={name} value={i}>{name}</option>)}</select></label>
        <label className={styles.field}>Hours per week<select value={input.hours} onChange={e => edit({ hours: Number(e.target.value) })}>{studyHours.map(n => <option key={n} value={n}>{n ? `${n} hours` : "Not sure — manual pace"}</option>)}</select></label>
        <label className={styles.field}>Target timeline · optional<select value={input.target} onChange={e => edit({ target: Number(e.target.value) })}>{studyTargets.map(n => <option key={n} value={n}>{n ? `${n} weeks` : "No deadline"}</option>)}</select></label>
      </div><div className={styles.actions}><button className={styles.primary} disabled={storage === "loading"}>Next: rate my skills →</button></div>
    </form>}
    {screen === "ratings" && <form onSubmit={e => { e.preventDefault(); if (!completeStudyInput(input)) return; pendingReady.current = true; commit({ ...state, screen: "result", committed: { ...input, ratings: { ...input.ratings } } }, true); }}>
      <p>Self-ratings guide the workload. They are not tested grades. Strong shortens only that subject; foundations in other subjects stay.</p>
      <div className={styles.ratings}>{studySkills.map(skill => <label className={styles.field} key={skill}>{studyDefinitions[skill].name}<select required value={input.ratings[skill]} onChange={e => edit({ ratings: { ...input.ratings, [skill]: e.target.value } })}><option value="">Choose a level</option>{Object.entries(ratingNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>)}</div>
      <div className={styles.actions}><button type="button" onClick={() => commit({ ...state, screen: "goals" }, true)}>← Goals & time</button><button className={styles.primary}>{state.committed ? "Apply updated study plan →" : "Build my free plan →"}</button></div>
    </form>}
    {plan && <>
      <p>{studyGoals[plan.input.goal]} · {plan.totalHours} budget hours · {plan.duration ? `about ${plan.duration} weeks at ${plan.input.hours}h/week` : "manual pace"}. Planning estimates, not deadlines or a job guarantee.</p>
      <div className={styles.notice}><h3>Start with SQL · {plan.stages[0].hours} hours · {plan.sqlCount} questions</h3><p>{plan.input.ratings.sql === "weak" ? "Build the foundation before stretch questions: filters, grouping, NULLs and joins. Start with the free grouping lesson and count delivered IDs in tracking.csv." : "Check a mixed problem before adding new tools. Explain a window frame and save a query plus one mistake."}</p><p>{plan.stages[0].questions.filter(q => q.isFree).length} Free · {plan.stages[0].questions.filter(q => !q.isFree).length} Premium. {plan.input.ratings.sql === "weak" ? "The free warm-up is separate." : "Start with a free question from this list."}</p><Link prefetch={false} className={styles.primary} href={roadmap2027Link(firstQuestion!.href, search)} onNavigate={() => { const q = firstQuestion!; studyPlanEvent("practice_open", q); rememberPracticeReturn("study-first", projectState, answerOpen); }} id="study-first">Open first Free SQL question →</Link><p>{plan.evidence}</p><p>{plan.focus}</p><p>{plan.tight ? `Your ${plan.input.target}-week target is short of the ${plan.duration}-week estimate. Extend it or do one evidence item first; don’t compress the work.` : "Adjust after your first study session. More hours do not guarantee faster understanding."}</p></div>
      <p className={styles.muted}>TDF question badges show current catalogue access. Free samples do not need login where supported; submitting requires a free account. Premium questions keep their existing access rules. Study sources and local project work are free alternatives, so a purchase is not required to follow this plan.</p>
      <details className={styles.feedback}><summary>My calendar · {plan.duration ? `${plan.duration} target weeks` : "manual sequence"}</summary><p>Spare hours carry into the next subject. The overall total is rounded once. Project work is included in the subject budgets; project step numbers below are not calendar weeks.</p>{plan.calendar.length ? plan.calendar.map(w => <p key={w.week}><strong>Calendar week {w.week}</strong> · {w.stages.map(s => `${s.name} ${s.hours}h`).join(" + ")}</p>) : <p>Follow the subjects in order, one evidence item per session. No finish date is calculated.</p>}</details>
      {plan.stages.map(stage => <details className={styles.feedback} key={stage.skill} open={stage.skill === "sql"}>
        <summary>{stage.name} · {stage.hours}h · {stage.questions.length} linked questions {stage.endWeek ? `· calendar weeks ${stage.startWeek}–${stage.endWeek}` : ""} · Free study/project option</summary>
        <p>{ratingNames[stage.rating]}. Budget: study {stage.study}h, practice {stage.practice}h, review {stage.review}h.</p><p><strong>Study:</strong> {stage.topics}</p><p><a href={stage.skill === "sql" && stage.rating === "strong" ? "https://www.postgresql.org/docs/current/tutorial-window.html" : stage.freeHref} target="_blank" rel="noreferrer">{stage.skill === "sql" && stage.rating === "strong" ? "PostgreSQL: window functions" : stage.freeTitle} ↗ · Free reading</a></p>
        <p><strong>Keep:</strong> {stage.output}</p><p>{stage.project} <button onClick={() => onStart(plan.input.background, stage.week)}>Open project step {stage.week + 1} ↓</button>{stage.skill === "sql" && <a href="/roadmap-2027/tracking.csv" download> tracking.csv ↓</a>}</p>
        {stage.skill === "sql" && stage.rating === "weak" && <p className={styles.muted}>Foundation path: begin with SELECT, GROUP BY and JOIN examples in the free reading and local CSV. These {stage.questions.length} TDF questions progress into windows and later stretch work; they are not all beginner or Free.</p>}
        {Array.from(new Set(stage.questions.map(q => q.topic))).map(topic => <div key={topic}><h4>{topic}</h4><ol className={styles.questionList}>{stage.questions.filter(q => q.topic === topic).map(q => <Resource key={q.id} item={q} search={search} remember={id => rememberPracticeReturn(id, projectState, answerOpen)} />)}</ol></div>)}
        <p className={styles.muted}>Optional written reference: <strong>{stage.theory}</strong>. <a href={topmate} target="_blank" rel="noreferrer" onClick={() => studyPlanEvent("theory_open")}>Sold separately on Topmate ↗</a>. Not included with TDF Premium. Existing buyers: check your original order before buying again. No PDFs are hosted here.</p>
      </details>)}
      <div className={styles.actions}><button onClick={() => commit({ ...state, input: { ...state.committed!, ratings: { ...state.committed!.ratings } }, screen: "goals" }, true)}>Edit my study plan</button><StudyDownload kind="pdf" /></div>
    </>}
    <div className={styles.actions}>{state.committed && screen !== "result" && <button onClick={() => commit({ ...state, input: { ...state.committed!, ratings: { ...state.committed!.ratings } }, screen: "result" }, true)}>Cancel — keep saved plan</button>}<button onClick={manual}>Use or resume the eight-week project ↓</button><button onClick={reset}>Reset study plan only</button></div>
    <p className={styles.muted} role="status">{storage === "loading" ? "Checking browser storage…" : storage === "unreadable" ? "This visit only. We couldn’t load your saved progress. Changes here won’t replace it." : storage === "visit" ? "Storage is unavailable. Keep this tab open and use email sign-in to save a PDF." : "Saved only in this browser on this site."} Ratings, goals and background stay local. Reset leaves the old plan and project checklists intact. Opening a question is not completion.</p>
  </section>;
}
