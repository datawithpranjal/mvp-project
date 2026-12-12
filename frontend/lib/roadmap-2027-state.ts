export const ROADMAP_2027_KEY = "tdf:de-roadmap:2027:v1";

export interface Roadmap2027State {
  track: number;
  done: string[];
  last: number[];
}

export function parseRoadmap2027State(raw: string | null): Roadmap2027State {
  const empty = { track: 0, done: [], last: [0, 0, 0] };
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    if (!value || typeof value !== "object") return empty;
    const saved = value as Partial<Roadmap2027State>;
    return {
      track: Number.isInteger(saved.track) && [0, 1, 2].includes(saved.track!) ? saved.track! : 0,
      done: Array.isArray(saved.done)
        ? [...new Set(saved.done.filter((id): id is string => typeof id === "string" && /^[012]-[0-7]-[012]$/.test(id)))]
        : [],
      last: empty.last.map((_, track) => {
        const week = saved.last?.[track];
        return Number.isInteger(week) && week! >= 0 && week! < 8 ? week! : 0;
      })
    };
  } catch {
    return empty;
  }
}

// Carry only attribution already present on entry. Never mint an acquisition
// source or placement for an internal guide-to-lab navigation.
export function roadmap2027Link(path: string, entrySearch: string): string {
  const url = new URL(path, "https://datawithpranjal.com");
  const entry = new URLSearchParams(entrySearch);
  for (const name of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const value = entry.get(name);
    if (value) url.searchParams.set(name, value);
  }
  return url.pathname + url.search + url.hash;
}
