import Link from "next/link";
import { StudyDownload } from "../../../components/study-download";

export const metadata = {
  title: "1,000 India data engineering job listings | The Data Foundry",
  robots: { index: false, follow: true }
};

export default function ResearchPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 sm:py-20">
      <p className="text-xs font-bold uppercase tracking-widest text-teal-200">Data Engineering Roadmap 2027</p>
      <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">Explore the 1,000 job listings behind the roadmap</h1>
      <p className="mt-5 text-lg leading-relaxed text-slate-300">
        Download the India study with job titles, companies, locations, dates, source links and skill mentions.
        Open the CSV in Excel or Google Sheets.
      </p>
      <div className="my-7 flex flex-col items-start gap-3">
        <StudyDownload kind="csv" className="rounded-xl bg-teal-300 px-5 py-3 font-bold text-slate-950 hover:bg-teal-200" />
        <p className="text-sm text-slate-300">Free sign-in required · CSV · 232 KB · No Premium subscription needed</p>
      </div>
      <section className="border-t border-slate-500/40 py-6">
        <h2 className="text-xl font-bold">Check the numbers yourself</h2>
        <p className="mt-2 leading-relaxed text-slate-300">
          Filter the SQL column to 1 to find 778 listings that mention SQL. A mention may be optional.
          This selected sample of 2026 postings doesn’t measure hiring growth. Some listings may have closed.
        </p>
      </section>
      <Link className="font-semibold text-teal-200 underline underline-offset-4" href="/roadmap/2027#personal-plan-title">Build your free personalised roadmap →</Link>
    </main>
  );
}
