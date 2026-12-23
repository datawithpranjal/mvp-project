export type ThemePreference = "dark" | "light";

const STORAGE_KEY = "the-data-foundry-theme-v1";
export const THEME_UPDATED_EVENT = "theme-updated";
let visitTheme: ThemePreference | null = null;

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getThemePreference(): ThemePreference {
  if (visitTheme) return visitTheme;
  try {
    if (!canUseStorage()) return "dark";
    const storedTheme = window.localStorage.getItem(STORAGE_KEY);
    return storedTheme === "light" ? "light" : "dark";
  } catch {
    return typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark";
  }
}

export function applyThemePreference(theme: ThemePreference): void {
  if (typeof document === "undefined") {
    return;
  }

  document.documentElement.dataset.theme = theme;
}

export function saveThemePreference(theme: ThemePreference): void {
  visitTheme = theme;
  try {
    if (canUseStorage()) {
      window.localStorage.setItem(STORAGE_KEY, theme);
      visitTheme = null;
    }
  } catch {
    // Keep an explicit choice usable for this visit when storage is denied.
  }

  applyThemePreference(theme);
  window.dispatchEvent(new Event(THEME_UPDATED_EVENT));
}

