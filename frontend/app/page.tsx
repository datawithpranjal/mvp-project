import Image from "next/image";
import Link from "next/link";
import { TrackedLink } from "../components/tracked-link";
import { tdfMetadata } from "../lib/public-seo";
import { getRecommendedScenarioSlug } from "../lib/scenarios";
import { RevenuePreview } from "./revenue-preview";
import styles from "./home.module.css";

export const metadata = tdfMetadata("/");

const tracks = [
  ["SQL", "Find the second-highest salary", "/labs/sql?lab=sql-coding-01-second-highest-salary", "M4 5a8 3 0 1 0 16 0 8 3 0 1 0-16 0v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0"],
  ["Python", "Reverse a string", "/labs/python?lab=python-coding-01-reverse-a-string", "M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18"],
  ["PySpark", "Stop duplicates on rerun", "/labs/pyspark?lab=pyspark-append-rerun-duplicates", "M13 2 3 14h8l-1 8 11-13h-9z"],
  ["Data modelling", "Handle backdated changes", "/labs/data-modelling", "m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"]
];

export default function HomePage() {
  return (
    <main className={styles.home}>
      <div className={styles.content}>
        <section className={styles.hero} aria-labelledby="home-title">
          <div className={styles.intro}>
            <p className={styles.eyebrow}>Data engineering practice</p>
            <h1 id="home-title">Fix the pipeline.<br /><span>Explain the fix.</span></h1>
            <p className={styles.lead}>
              Debug broken SQL, trace PySpark failures and defend your decisions in an interview. Start with a revenue report that counts cancelled orders.
            </p>
            <div className={styles.actions}>
              <TrackedLink id="homepage-primary-start" href={`/scenarios/${getRecommendedScenarioSlug()}`}
                event="homepage_start_clicked" eventPayload={{ destination: "first_free_scenario" }}
                aria-describedby="free-sql-account" className={styles.primary}>
                Try the free SQL scenario <span aria-hidden="true">→</span>
              </TrackedLink>
              <Link href="/roadmap/2027#personal-plan-title" className={styles.secondary}>Build my roadmap</Link>
            </div>
            <p id="free-sql-account" className={styles.account}>Run the sample without signing in. Submit with a free account.</p>
            <a href="https://www.youtube.com/channel/UCUTDd3ieNmKDtHu4VJAsNZA" className={styles.founder}>
              <Image priority src="/pranjal.png" width={52} height={52} alt="" />
              <span><strong>Built by Pranjal</strong>Senior Data Engineer · Data with Pranjal <span aria-hidden="true">↗</span></span>
            </a>
          </div>
          <RevenuePreview />
        </section>
        <section className={styles.practice} aria-labelledby="free-title">
          <div className={styles.heading}>
            <h2 id="free-title">Start with a free exercise</h2>
            <TrackedLink id="homepage-catalogue-link" href="/labs" event="homepage_start_clicked"
              eventPayload={{ choice: "explore_labs" }}>Browse all practice →</TrackedLink>
          </div>
          <div className={styles.tracks}>
            {tracks.map(([label, task, href, icon]) => (
              <Link key={href} href={href}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d={icon} /></svg>
                <strong>{label}</strong>
                <span>{task}</span>
              </Link>
            ))}
          </div>
          <div className={styles.more}>
            <Link href="/scenarios">Explore production scenarios →</Link>
            <Link href="/projects/ecommerce-pipeline">Project sandbox · Replay an order feed →</Link>
          </div>
        </section>
        <section className={styles.premium} aria-labelledby="premium-title">
          <div>
            <h2 id="premium-title">Go deeper with Premium</h2>
            <p>Get hints, model explanations and follow-up questions for more cases.</p>
            <Link href="/scenarios/revenue-drop-new-successful-status">Preview the revenue drop case →</Link>
          </div>
          <div>
            <p id="premium-duration">₹199/month or ₹999/year</p>
            <TrackedLink id="homepage-premium-link" href="/pricing#unlock-premium" event="premium_unlock_clicked"
              eventPayload={{ source: "homepage_hero" }} aria-describedby="premium-duration"
              className={styles.secondary}>View Premium plans →</TrackedLink>
          </div>
        </section>
      </div>
    </main>
  );
}
