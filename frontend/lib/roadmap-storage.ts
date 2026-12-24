// A successful read, including an empty key, must precede any mutation.
// An unreadable record remains protected for this mounted reader's lifetime.
export function createRoadmapStorageGate(key: string) {
  let readable = false;
  return {
    get readable() { return readable; },
    read(): { ok: true; raw: string | null } | { ok: false } {
      readable = false;
      try {
        const raw = window.localStorage.getItem(key);
        readable = true;
        return { ok: true, raw };
      } catch { return { ok: false }; }
    },
    write(raw: string): boolean {
      if (!readable) return false;
      try { window.localStorage.setItem(key, raw); return true; }
      catch { return false; }
    },
    remove(): boolean {
      if (!readable) return false;
      try { window.localStorage.removeItem(key); return true; }
      catch { return false; }
    }
  };
}
