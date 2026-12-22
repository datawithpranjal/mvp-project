"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { TrackedLink } from "../tracked-link";
import { SQL_DAYS, dayHref, homeDay, type SqlDay } from "../../lib/free-sql-challenge";
import { useChallenge } from "./use-challenge";
import styles from "./challenge.module.css";
export function HomeChallengeStart({ className }: { className: string }) {
  const { progress, ready } = useChallenge();
  const day = homeDay(progress), resume = progress.opened.includes(day) && !progress.matched.includes(day);
  const label = !ready || !progress.opened.length ? "Start free SQL · Day 1" : resume ? `Resume SQL · Day ${day}` : progress.matched.length === 3 ? "Revisit the free SQL challenge" : `Next free SQL · Day ${day}`;
  return <TrackedLink id="homepage-primary-start" href={dayHref(day)} event="homepage_start_clicked" eventPayload={{ destination: "first_free_scenario" }} aria-describedby="free-sql-account" className={className}>{label}<span aria-hidden="true">→</span></TrackedLink>;
}
export function HomeChallengeSummary() {
  const { progress, ready, persistent, mode } = useChallenge();
  if (!ready || !progress.opened.length) return null;
  return <p className={styles.note}>{progress.matched.length} of 3 visible samples matched. {persistent ? "Progress stays in this browser." : "Challenge progress is for this visit; browser storage or account identity is unavailable."} No waiting between days.</p>;
}
export function ChallengeIntro({ day, run, edit, beforeNavigate }: { day: SqlDay; run: ReactNode; edit: () => void; beforeNavigate: () => void }) {
  const { progress, persistent, mode, ready } = useChallenge();
  return <div className={styles.intro}>
    <p className={styles.eyebrow}>Free SQL challenge · Day {day.day} of 3</p>
    <nav aria-label="Free SQL challenge days" className={styles.days}>{SQL_DAYS.map(d => <Link key={d.day} href={dayHref(d.day)} onNavigate={beforeNavigate} aria-current={day.day === d.day ? "step" : undefined} aria-label={`Day ${d.day}: ${d.title}${ready && progress.matched.includes(d.day) ? ", visible sample matched" : ""}`}>Day {d.day}<span className={styles.wide}> · {d.title}</span>{ready && progress.matched.includes(d.day) ? <span className={styles.wide}> · sample matched</span> : null}</Link>)}</nav>
    <h1>{day.title}</h1><p>{day.task}</p>
    <p id="sql-challenge-access" className={styles.note}>Check the visible sample without signing in. Submit with a free account. A match is sample feedback, not completion.</p>
    <div className={styles.actions}>{run}<button type="button" onClick={edit}>Edit your SQL</button></div>
    <p className={styles.note}>Three practice days, at your pace. No waiting. {ready && !persistent ? "Challenge progress lasts this visit; browser storage or account identity is unavailable." : "Progress stays in this browser, not across devices."}</p>
  </div>;
}
export function ChallengeFeedback({ day, matched, children, edit, retry, busy, checked, beforeNavigate }: { day: SqlDay; matched: boolean; children: ReactNode; edit: () => void; retry: () => void; busy: boolean; checked: boolean; beforeNavigate: () => void }) {
  const next = SQL_DAYS.find(d => d.day === day.day + 1);
  return <section tabIndex={-1} id="sql-challenge-feedback" className={styles.feedback} aria-label="Free SQL sample feedback">
    {children}
    <div className={styles.recovery}>
      <p>{matched ? "The current SQL matches this visible sample only. You can keep practising or open another free task." : !checked ? "Your SQL hasn’t been checked. Your draft is still here; edit or try again." : "Your current SQL has not matched the sample. Keep your draft, inspect the data, then edit and run again. Premium is optional."}</p>
      <div className={styles.actions}><button type="button" onClick={edit}>Return to your SQL</button><button type="button" onClick={retry} disabled={busy}>Retry visible sample</button>
        {matched && next ? <Link href={dayHref(next.day)} onNavigate={beforeNavigate}>Next free task · Day {next.day}: {next.title}</Link> : null}</div>
      {matched && !next ? <p>Day 3 sample matched. Revisit any day above; these sample matches do not record a submission or establish independent mastery.</p> : null}
    </div>
  </section>;
}
