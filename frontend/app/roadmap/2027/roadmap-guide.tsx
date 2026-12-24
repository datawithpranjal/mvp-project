"use client";

import { StudyDownload } from "../../../components/study-download";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { focus, kits, labs, tracks, weeks } from "../../../lib/roadmap-2027";
import { parseRoadmap2027State, ROADMAP_2027_KEY, roadmap2027Link, type Roadmap2027State } from "../../../lib/roadmap-2027-state";
import styles from "./roadmap.module.css";
import { PersonalPlanBuilder, rememberPersonalPlanReturn, StudyPlanPrint, takeStudyProjectReturn } from "./personal-plan";
import { personalPlanEvent } from "../../../lib/roadmap-personal-events";
import type { PersonalPlan } from "../../../lib/roadmap-personal-plan";
import type { StudyPlan } from "../../../lib/roadmap-study-plan";
import { createRoadmapStorageGate } from "../../../lib/roadmap-storage";

const finalEvidence = [
  "A runnable repository and one honest résumé bullet identifying this as a personal project.",
  "A short incident walkthrough separating your team’s role at work from your own recovery demo.",
  "A benchmark table and a replay test that would fail if a future update reached training data."
];
const pathNames = ["first-role", "support", "working-engineer"];
const weekOneSelfCheck = "Two deliveries qualify both times, A and B. The last row repeats A’s 19:42 delivery. Copying it again takes the number of delivered rows from three to four. If you got three then four, you counted confirmations. Count each delivery ID once if it has a delivered event. A pickup alone doesn’t qualify.";
const previewPath = "/scenarios/revenue-drop-new-successful-status";
const guideEntryKey = "tdfRoadmap2027Entry";
// Only an opaque entry identity goes in history. Reading state lives in this
// tab's module memory and is discarded on reload or a different return.
let previewReturn: {
  entry: string; url: string; open: boolean; progress: Roadmap2027State;
  departed: boolean; stop: () => void;
} | null = null;

function clearPreviewReturn() {
  previewReturn?.stop();
  previewReturn = null;
}

function takePreviewReturn() {
  const returning = previewReturn?.departed && previewReturn.entry === window.history.state?.[guideEntryKey]
    && previewReturn.url === window.location.href ? previewReturn : null;
  clearPreviewReturn();
  return returning;
}

function rememberPreviewReturn(open: boolean, progress: Roadmap2027State) {
  clearPreviewReturn();
  const entry = window.crypto.randomUUID();
  window.history.replaceState({ ...window.history.state, [guideEntryKey]: entry }, "", window.location.href);
  rememberPersonalPlanReturn(entry);
  const pending = { entry, url: window.location.href, open, progress, departed: false, stop: () => {} };
  const onPopState = (event: PopStateEvent) => {
    if (pending.departed && event.state?.[guideEntryKey] === entry && window.location.href === pending.url) {
      pending.stop();
    } else if (!pending.departed || ![previewPath, "/pricing"].includes(window.location.pathname)) {
      clearPreviewReturn();
    }
  };
  pending.stop = () => {
    window.removeEventListener("popstate", onPopState, true);
    window.removeEventListener("pagehide", clearPreviewReturn);
  };
  previewReturn = pending;
  // Discard unrelated traversals before the router restores their page.
  window.addEventListener("popstate", onPopState, true);
  window.addEventListener("pagehide", clearPreviewReturn, { once: true });
}

export function RoadmapGuide() {
  const [state, setState] = useState<Roadmap2027State>(() => parseRoadmap2027State(null));
  const [saved, setSaved] = useState<"loading" | "device" | "visit" | "unreadable">("loading");
  const storage = useRef(createRoadmapStorageGate(ROADMAP_2027_KEY));
  const [search, setSearch] = useState("");
  const [origin, setOrigin] = useState("https://thedatafoundry.in");
  const [round, setRound] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [showWeekOneAnswer, setShowWeekOneAnswer] = useState(false);
  const [returnedToPreview, setReturnedToPreview] = useState(false);
  const [personalPlan, setPersonalPlan] = useState<PersonalPlan | null>(null);
  const [studyPlan, setStudyPlan] = useState<StudyPlan | null>(null);
  const plan = useRef<HTMLElement>(null);
  const detail = useRef<HTMLElement>(null);
  const firstOption = useRef<HTMLButtonElement>(null);
  const preview = useRef<HTMLAnchorElement>(null);
  const navigationTarget = useRef<"week" | "track" | "preview" | null>(null);

  useEffect(() => {
    setSearch(window.location.search);
    setOrigin(window.location.origin);
    const returning = takePreviewReturn();
    const studyReturning = takeStudyProjectReturn();
    let loaded = parseRoadmap2027State(null);
    const read = storage.current.read();
    if (read.ok) {
      loaded = parseRoadmap2027State(read.raw);
    } else {
      // Keep visit-only ticks on this matched round trip; readable storage is
      // always authoritative, including edits made in another tab while away.
      const fallback = returning ?? studyReturning;
      if (fallback) loaded = { ...fallback.progress, done: [...fallback.progress.done], last: [...fallback.progress.last] };
    }
    const selectedPath = pathNames.indexOf(new URLSearchParams(window.location.search).get("path") ?? "");
    if (selectedPath >= 0) loaded.track = selectedPath;
    const linkedWeek = window.location.hash.match(/^#week-([1-8])$/);
    if (linkedWeek) {
      loaded.last[loaded.track] = Number(linkedWeek[1]) - 1;
      navigationTarget.current = "week";
    }
    if (returning && loaded.track === returning.progress.track && loaded.last[loaded.track] === 0) {
      setShowWeekOneAnswer(returning.open);
      setReturnedToPreview(true);
      navigationTarget.current = "preview";
    }
    if (studyReturning && loaded.track === studyReturning.progress.track && loaded.last[loaded.track] === 0) setShowWeekOneAnswer(studyReturning.open);
    setState(loaded);
    const persisted = storage.current.write(JSON.stringify(loaded));
    setSaved(!read.ok ? "unreadable" : persisted ? "device" : "visit");
    return () => {
      const departure = previewReturn;
      if (!departure) return;
      // The router writes the destination during the unmount commit. Verify
      // that it actually reached Preview after that commit, not just a click.
      requestAnimationFrame(() => {
        if (previewReturn !== departure) return;
        if (window.location.pathname === previewPath && window.history.state?.[guideEntryKey] !== departure.entry) departure.departed = true;
        else clearPreviewReturn();
      });
    };
  }, []);

  const track = state.track;
  const week = state.last[track];
  useEffect(() => {
    if (saved === "loading" || !navigationTarget.current) return;
    const kind = navigationTarget.current;
    const target = kind === "preview" ? preview.current : kind === "week" ? detail.current : plan.current;
    navigationTarget.current = null;
    if (kind === "preview") {
      // Let the returned disclosure and router layout settle before resuming.
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: "center" });
        });
      });
      return () => cancelAnimationFrame(frame);
    }
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, [track, week, saved]);
  useEffect(() => {
    if (!returnedToPreview) return;
    const keepPreviewVisible = () => {
      if (document.activeElement === preview.current) preview.current?.scrollIntoView({ block: "center" });
    };
    window.addEventListener("resize", keepPreviewVisible);
    return () => window.removeEventListener("resize", keepPreviewVisible);
  }, [returnedToPreview]);
  const current = weeks[week];
  const tasks = (w: number) => [weeks[w][5], weeks[w][6], focus[track][w]];
  const taskId = (w: number, task: number) => `${track}-${w}-${task}`;
  const checked = (w: number, task: number) => state.done.includes(taskId(w, task));
  const count = (w: number) => tasks(w).filter((_, task) => checked(w, task)).length;
  const total = weeks.reduce((sum, _, w) => sum + count(w), 0);
  const evidence = (w: number) => w === 7 ? finalEvidence[track] : weeks[w][7];
  const guideLink = (w: number) => origin + roadmap2027Link(`/roadmap/2027?path=${pathNames[track]}#week-${w + 1}`, search);
  const labLink = (w: number) => roadmap2027Link(`/labs/${labs[weeks[w][4]][2]}`, search);

  function commit(next: Roadmap2027State) {
    setState(next);
    const persisted = storage.current.write(JSON.stringify(next));
    setSaved(!storage.current.readable ? "unreadable" : persisted ? "device" : "visit");
  }

  function go(nextWeek: number) {
    clearPreviewReturn();
    setReturnedToPreview(false);
    setShowWeekOneAnswer(false);
    navigationTarget.current = "week";
    const last = [...state.last];
    last[track] = nextWeek;
    commit({ ...state, last });
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#week-${nextWeek + 1}`);
  }

  function chooseTrack(nextTrack: number) {
    clearPreviewReturn();
    setReturnedToPreview(false);
    setShowWeekOneAnswer(false);
    navigationTarget.current = "track";
    commit({ ...state, track: nextTrack });
    const url = new URL(window.location.href);
    url.searchParams.set("path", pathNames[nextTrack]);
    url.hash = `week-${state.last[nextTrack] + 1}`;
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }

  function startPersonalPlan(nextTrack: number, nextWeek: number) {
    clearPreviewReturn();
    setReturnedToPreview(false);
    setShowWeekOneAnswer(false);
    navigationTarget.current = "week";
    const last = [...state.last];
    last[nextTrack] = nextWeek;
    commit({ ...state, track: nextTrack, last });
    const url = new URL(window.location.href);
    // Background stays local. An explicit Start replaces a prior path override
    // without copying the assessment profile into the URL.
    url.searchParams.delete("path");
    url.hash = `week-${nextWeek + 1}`;
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // Also settle focus when this is already the selected track/week.
    requestAnimationFrame(() => { detail.current?.focus({ preventScroll: true }); detail.current?.scrollIntoView({ block: "start" }); });
  }

  function toggle(w: number, task: number) {
    const id = taskId(w, task);
    commit({ ...state, done: checked(w, task) ? state.done.filter(value => value !== id) : [...state.done, id] });
  }

  const correct = choice === (round ? 4 : 2);
  const feedback = round
    ? correct ? "Four deliveries happened before 8 PM. Dispatch still knew about only two. Report: 4; dispatch replay: 2."
      : choice === 2 ? "Two were visible then. Now count every delivery in the delivered-at column."
        : "D happened at 7:59 PM, even though the app saw it later. Count it in the revised report."
    : correct ? "A and B were visible. C happened at 7:58 PM but appeared at 8:07 PM. Report: 3; dispatch replay: 2."
      : choice === 3 ? "All three happened before 8 PM. Check when C first appeared in the app."
        : "A and B were both visible before 8 PM. Check the final column again.";

  return (
    <main className={styles.page}>
      <div className={styles.interactive}>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>DATA ENGINEERING ROADMAP 2027 · FREE TO CUSTOMISE</p>
          <h1>Your data engineering<br />study plan for 2027.</h1>
          <p>Rate your skills. Set your weekly time. Get topics, a realistic study calendar and practice questions. Customise without signing in. Sign in free to save a PDF.</p>
          <Link href="/roadmap">Looking for the 30-exercise Core Path? →</Link>
        </section>

        <PersonalPlanBuilder onStart={startPersonalPlan} onPlan={setStudyPlan} onLegacy={setPersonalPlan} projectState={state} answerOpen={showWeekOneAnswer} />

        <section className={styles.challenge} aria-labelledby="challenge-question">
          <div><p className={styles.eyebrow}>THE 8 PM CHALLENGE · FICTIONAL DATA</p>
            <h2 id="challenge-question">{round ? "What changes after a late update?" : "What did dispatch know at 8 PM?"}</h2>
            <p>{round ? "D arrived late. How many deliveries actually happened before 8 PM in the revised report?" : "Count deliveries visible in the app before 8 PM. All times are IST on the same evening."}</p>
            <p className={styles.small}>Delivery time and first visibility answer different questions. Your answers here do not create a TDF result or attempt.</p>
          </div>
          <div>
            <table><caption>Deliveries at one fictional hub · same day, IST</caption><thead><tr><th>Delivery</th><th>Delivered</th><th>Visible in app</th></tr></thead>
              <tbody>{[["A", "7:42", "7:43"], ["B", "7:51", "7:52"], ["C", "7:58", "8:07"], ["D", "7:59", "8:15"]].slice(0, 3 + round).map(row => <tr key={row[0]}><td>{row[0]}</td><td>{row[1]} PM</td><td>{row[2]} PM</td></tr>)}</tbody>
            </table>
            <div className={styles.options} role="group" aria-labelledby="challenge-question">{(round ? [2, 3, 4] : [1, 2, 3]).map((n, i) => <button key={`${round}-${n}`} ref={i === 0 ? firstOption : undefined} aria-pressed={choice === n} onClick={() => setChoice(n)}>{n}</button>)}</div>
            <div className={styles.feedback} role="status">{choice !== null && <><p><strong>{correct ? "Correct. " : "Try again. "}</strong>{feedback}</p>{correct && <button onClick={() => {
              if (round) { plan.current?.focus(); plan.current?.scrollIntoView({ block: "start" }); }
              else { setRound(1); setChoice(null); requestAnimationFrame(() => firstOption.current?.focus({ preventScroll: true })); }
            }}>{round ? "Choose a practice path ↓" : "Try the late update →"}</button>}</>}</div>
            <button className={styles.textButton} onClick={() => { setRound(0); setChoice(null); }}>Restart challenge</button>
          </div>
        </section>

        <section className={styles.plan} id="manual-plan" ref={plan} tabIndex={-1} aria-labelledby="plan-title">
          <p className={styles.eyebrow}>YOUR 8-WEEK PLAN · LOCAL PROJECT</p><h2 id="plan-title">Choose where you’re starting.</h2>
          <div className={styles.tracks} role="group" aria-label="Choose your background">{tracks.map(([name], i) => <button key={name} aria-pressed={track === i} onClick={() => chooseTrack(i)}>{name}</button>)}</div>
          <p>{tracks[track][1]}</p>
          <div className={styles.saveNotice} role="status"><strong>{saved === "loading" ? "Checking browser storage…" : saved === "device" ? "Saved in this browser" : "This visit only"}</strong><span>{saved === "unreadable" ? "We couldn’t load your saved progress. Changes here won’t replace it." : saved === "visit" ? "Browser storage is unavailable. Keep this tab open and use email sign-in to print your plan." : "Each path keeps its own checklist and last week on this device."} Your checkmarks are self-review, separate from TDF lab results and account history.</span></div>
          <div className={styles.board}>
            <aside className={styles.weekList} aria-label="Project weeks"><p aria-live="polite"><strong>{total} / 24 tasks checked</strong></p>
              <nav aria-label="Choose a project week">{weeks.map((w, i) => <button key={w[1]} aria-current={week === i ? "step" : undefined} onClick={() => go(i)}><span>{String(i + 1).padStart(2, "0")}</span>{w[1]}<small>{count(i)}/3</small></button>)}</nav>
              <label className={styles.mobileWeek}>Select a week<select value={week} onChange={event => go(Number(event.target.value))}>{weeks.map((w, i) => <option key={w[1]} value={i}>Week {i + 1} · {w[1]} ({count(i)}/3)</option>)}</select></label>
            </aside>
            <article className={styles.detail} id={`week-${week + 1}`} ref={detail} tabIndex={-1} aria-labelledby="week-title">
              <p className={styles.eyebrow}>WEEK {week + 1} / {current[0]}</p><h3 id="week-title">{current[2]}</h3><p>{current[3]}</p>
              {week === 0 && <div className={styles.firstAction}><strong>Start here: download tracking.csv and work locally.</strong><p>Use a local SQL editor or Python with SQLite. The optional lab below uses a different dataset; it does not run or validate this delivery project.</p><a className={styles.primary} href="/roadmap-2027/tracking.csv" download="tracking.csv">Download tracking.csv ↓</a></div>}
              <h4>This week’s tasks</h4><div className={styles.tasks}>{tasks(week).map((task, i) => <label key={task}><input type="checkbox" checked={checked(week, i)} disabled={saved === "loading"} onChange={() => toggle(week, i)} /><span>{task}</span></label>)}</div>
              {week === 0 && <details key={`${track}-${week}-self-check`} className={styles.kit} open={showWeekOneAnswer} onToggle={event => setShowWeekOneAnswer(event.currentTarget.open)}>
                <summary>Check my result after both runs</summary>
                {showWeekOneAnswer && <p>{weekOneSelfCheck}</p>}
              </details>}
              {week === 0 && <aside className={styles.premiumPreview} aria-label="Optional Premium investigation">
                <p>A new payment status appeared. Reported revenue fell 30%. Did customers pay less, or did our query miss payments?</p>
                <Link href={previewPath} ref={preview}
                  onNavigate={() => { personalPlanEvent("premium_preview_open"); rememberPreviewReturn(showWeekOneAnswer, state); }}
                  onBlur={() => setReturnedToPreview(false)}
                  style={returnedToPreview ? { outline: "3px solid #eba72c", outlineOffset: "4px" } : undefined}>Preview a Premium investigation →</Link>
                <p>Optional. All eight weeks of this project remain free.</p>
              </aside>}
              <details key={`${track}-${week}`} className={styles.kit} open={week === 0}><summary>Download project files</summary><p>Fictional data. {kits[week][0]}</p><div className={styles.fileLinks}>{kits[week].slice(1).map(name => <a key={name} href={`/roadmap-2027/${name}`} download={name}>{name} ↓</a>)}</div></details>
              <div className={styles.evidence}><strong>Bring to your interview</strong><p>{evidence(week)}</p></div>
              <div className={styles.lab}><p className={styles.eyebrow}>{week === 0 ? "OPTIONAL WARM-UP" : "OPTIONAL RELATED PRACTICE"}</p><a href={labLink(week)} onClick={() => personalPlanEvent("practice_open", { lab: current[4] })}>{labs[current[4]][0]} →</a><p>{labs[current[4]][1]}. A separate existing lab, with its own inputs and finite feedback. Opening it or checking a task does not validate your project.</p></div>
              <div className={styles.weekControls}><button disabled={week === 0} onClick={() => go(week - 1)}>← Previous week</button><button disabled={week === 7} onClick={() => go(week + 1)}>Next week →</button></div>
            </article>
          </div>
          {total === 24 && <p role="status">All 24 tasks checked for your own review. Keep the evidence and revisit anything you cannot explain; this is not a TDF validation or certificate.</p>}
          <div className={styles.footer}><StudyDownload kind="pdf" className={styles.primary} /><Link href="/roadmap">Explore the 30-exercise Core Path →</Link></div>
        </section>
      </div>

      <p className={styles.printHelp}>To print your free roadmap, choose Download roadmap PDF on the roadmap page and sign in.</p>
      <section className={styles.printPlan} aria-label="Printable selected plan">
        <h1>Data Engineering Roadmap 2027</h1><p>The Data Foundry · {tracks[track][0]} · {total}/24 tasks checked · Self-review only</p>
        <p>One fictional delivery project. Work locally with SQL/Python. Times are IST on the same day unless a file includes dates. Checkmarks do not validate skills, create TDF attempts or update account history.</p>
        <p>Return to the native guide: <a href={guideLink(week)}>{guideLink(week)}</a>. Keep this PDF if browser storage is unavailable. File links download fictional CSVs; related labs use their own data.</p>
        {studyPlan && <StudyPlanPrint plan={studyPlan} />}
        {personalPlan && <div><h2>My personalised starting point</h2><p>{personalPlan.role} · {personalPlan.hours ? `${personalPlan.hours} hours/week; about ${personalPlan.duration} weeks` : "Manual pace"}. Planning targets only, no skill or job guarantee.</p><p>First review: Week {personalPlan.startWeek + 1}. {personalPlan.firstReason}</p><p>Keep: {personalPlan.evidence}</p><p>Target proof: {personalPlan.targetEvidence}</p><p>All eight project blocks follow below; prerequisites still apply.</p></div>}
        {weeks.map((w, i) => <article key={w[1]}><h2>Week {i + 1} — {w[2]}</h2><p>{w[3]}</p>
          {i === 0 && <p><strong>First build action: download tracking.csv and work locally in SQL or Python/SQLite. The SQL lab is an optional warm-up.</strong></p>}
          <ul>{tasks(i).map((task, j) => <li key={task}>{checked(i, j) ? "[✓]" : "[ ]"} {task}</li>)}</ul>
          {i === 0 && showWeekOneAnswer && <p><strong>Optional self-check (opened):</strong> {weekOneSelfCheck}</p>}
          <p><strong>Fictional project kit:</strong> {kits[i][0]}</p><ul>{kits[i].slice(1).map(name => <li key={name}><a href={`${origin}/roadmap-2027/${name}`}>{name}</a> — {origin}/roadmap-2027/{name}</li>)}</ul>
          <p><strong>Interview evidence:</strong> {evidence(i)}</p><p><a href={guideLink(i)}>Week {i + 1} guide and file instructions</a> · <a href={origin + labLink(i)}>Optional related practice: {labs[w[4]][0]}</a></p>
        </article>)}
      </section>
    </main>
  );
}
