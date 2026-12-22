// This store contains navigation/sample progress only. Existing scenario drafts stay in progress.ts.
export const CHALLENGE_KEY = "tdf-free-sql-challenge-v1";
export const SQL_DAYS = [
  { day: 1, id: "bpl-sql-001", slug: "wrong-group-by-grain-customer-revenue", title: "Customer revenue", task: "Return one row per customer with completed-order revenue. Run the starter to see why Asha appears twice, then edit your SQL." },
  { day: 2, id: "bpl-sql-002", slug: "left-join-where-filter-inner-join", title: "Keep every active customer", task: "Keep every active customer, including those without a SPRING_26 click. Show the latest qualifying click or NULL. Run the starter, then repair your SQL." },
  { day: 3, id: "bpl-sql-003", slug: "duplicate-revenue-payments-refunds-join", title: "Payments and refunds", task: "Return paid amount, refunded amount and net revenue for each order. The untouched starter nets 110 for order 5001; the target is 130. Run your current SQL and compare." }
] as const;
export type Day = 1 | 2 | 3;
export type SqlDay = typeof SQL_DAYS[number];
export type ChallengeProgress = { version: 1; current: Day; opened: Day[]; matched: Day[] };
export const emptyProgress = (): ChallengeProgress => ({ version: 1, current: 1, opened: [], matched: [] });
const isDay = (x: unknown): x is Day => x === 1 || x === 2 || x === 3;
export function challengeDay(s: { id: string; slug: string; isFree: boolean }) {
  return s.isFree ? SQL_DAYS.find(d => d.id === s.id && d.slug === s.slug) : undefined;
}
export function dayHref(day: Day) { return `/scenarios/${SQL_DAYS[day - 1].slug}#sql-challenge-task`; }
export function parseProgress(raw: string | null): ChallengeProgress {
  try {
    const x = JSON.parse(raw || "null");
    if (!x || x.version !== 1 || !isDay(x.current) || !Array.isArray(x.opened) || !Array.isArray(x.matched) ||
        Object.keys(x).some(k => !["version", "current", "opened", "matched"].includes(k)) ||
        !x.opened.every(isDay) || !x.matched.every(isDay)) return emptyProgress();
    const opened = [...new Set<Day>(x.opened)].sort();
    return { version: 1, current: x.current, opened, matched: [...new Set<Day>(x.matched)].filter(d => opened.includes(d)).sort() };
  } catch { return emptyProgress(); }
}
export function changeProgress(p: ChallengeProgress, day: Day, action: "open" | "edit" | "match"): ChallengeProgress {
  return { version: 1, current: day, opened: [...new Set([...p.opened, day])].sort(),
    matched: action === "match" ? [...new Set([...p.matched, day])].sort() : action === "edit" ? p.matched.filter(d => d !== day) : p.matched };
}
export function homeDay(p: ChallengeProgress): Day {
  return !p.matched.includes(p.current) && p.opened.includes(p.current) ? p.current : SQL_DAYS.find(d => !p.matched.includes(d.day))?.day ?? 1;
}
export interface ChallengeSampleScope {
  answer: string; revision: number; ownerEpoch: number; ownerToken: string | null; scenario: unknown;
}
export function ownsDisplayedSample(sample: ChallengeSampleScope | null, current: ChallengeSampleScope, busy: boolean) {
  return !!sample && !busy && sample.answer === current.answer && sample.revision === current.revision &&
    sample.ownerEpoch === current.ownerEpoch && sample.ownerToken === current.ownerToken && sample.scenario === current.scenario;
}
export type ChallengeOwner = { mode: "guest" | "member" | "unavailable"; key: string | null; session: string | null };
export const guestOwner = (): ChallengeOwner => ({ mode: "guest", key: `${CHALLENGE_KEY}:guest`, session: null });
export const unavailableOwner = (): ChallengeOwner => ({ mode: "unavailable", key: null, session: null });
export function memberOwner(id: string, session: string): ChallengeOwner {
  return { mode: "member", key: `${CHALLENGE_KEY}:user-${encodeURIComponent(id)}`, session };
}
function sameOwner(a: ChallengeOwner | undefined, b: ChallengeOwner) {
  return !!a && a.mode === b.mode && a.key === b.key && a.session === b.session;
}
export type Snapshot = { ready: boolean; mode: ChallengeOwner["mode"]; persistent: boolean; progress: ChallengeProgress };
export const INITIAL_SNAPSHOT: Snapshot = { ready: false, mode: "unavailable", persistent: false, progress: emptyProgress() };
export class ChallengeStore {
  private owner?: ChallengeOwner;
  private snapshot = INITIAL_SNAPSHOT;
  constructor(private readOwner: () => ChallengeOwner, private storage: () => Pick<Storage, "getItem" | "setItem">, private emit: () => void) {}
  getSnapshot = () => this.snapshot;
  refresh = (force = false) => {
    const owner = this.readOwner(), unchanged = sameOwner(this.owner, owner);
    if (unchanged && (!force || !this.snapshot.persistent)) return;
    this.owner = owner;
    let progress = emptyProgress(), persistent = false;
    if (owner.key) {
      try { progress = parseProgress(this.storage().getItem(owner.key)); persistent = true; }
      catch { /* Keep this owner visit-only, without touching existing draft keys. */ }
    }
    const next = { ready: true, mode: owner.mode, persistent, progress };
    // Refresh/storage listeners never write, so two tabs cannot echo writes back and forth.
    if (!unchanged || JSON.stringify(next) !== JSON.stringify(this.snapshot)) { this.snapshot = next; this.emit(); }
  };
  update(day: Day, action: "open" | "edit" | "match") {
    const owner = this.readOwner();
    // Drop a stale callback; only a subsequent action for the new active owner may advance it.
    if (!sameOwner(this.owner, owner)) { this.refresh(); return; }
    if (!isDay(day)) return;
    const progress = changeProgress(this.snapshot.progress, day, action);
    if (JSON.stringify(progress) === JSON.stringify(this.snapshot.progress)) return;
    let persistent = this.snapshot.persistent;
    if (owner.key && persistent) {
      try { this.storage().setItem(owner.key, JSON.stringify(progress)); } catch { persistent = false; }
    }
    this.snapshot = { ...this.snapshot, persistent, progress }; this.emit();
  }
  storageChanged(key: string | null) {
    this.refresh(key === null || key === this.owner?.key);
  }
}
