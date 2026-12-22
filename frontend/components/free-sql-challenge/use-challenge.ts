"use client";
import { useEffect, useSyncExternalStore } from "react";
import { AUTH_UPDATED_EVENT, getAuthToken, getCurrentUser } from "../../lib/auth";
import { ChallengeStore, INITIAL_SNAPSHOT, guestOwner, memberOwner, unavailableOwner } from "../../lib/free-sql-challenge";
const listeners = new Set<() => void>();
const store = new ChallengeStore(
  () => {
    try {
      const token = getAuthToken(), user = getCurrentUser();
      if (getAuthToken() !== token) return unavailableOwner();
      if (!token && !user) return guestOwner();
      if (token && user && typeof user.id === "string" && user.id.length && user.id.length <= 128) return memberOwner(user.id, token);
      return unavailableOwner();
    } catch { return unavailableOwner(); }
  },
  () => window.localStorage,
  () => listeners.forEach(fn => fn())
);
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function useChallenge() {
  const state = useSyncExternalStore(subscribe, store.getSnapshot, () => INITIAL_SNAPSHOT);
  useEffect(() => {
    store.refresh();
    const refresh = () => store.refresh();
    const storage = (e: StorageEvent) => store.storageChanged(e.key);
    window.addEventListener(AUTH_UPDATED_EVENT, refresh); window.addEventListener("storage", storage);
    return () => { window.removeEventListener(AUTH_UPDATED_EVENT, refresh); window.removeEventListener("storage", storage); };
  }, []);
  return { ...state, store };
}
