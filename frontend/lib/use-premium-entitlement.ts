"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { AUTH_UPDATED_EVENT, getAuthToken } from "./auth";
import {
  PREMIUM_ACCESS_UPDATED_EVENT,
  isAccessStorageChange,
  refreshPremiumAccessFromServer,
  type PremiumAccessRecord
} from "./premium-access";

export type PremiumEntitlementStatus = "checking" | "active" | "inactive" | "unavailable";

export function usePremiumEntitlement() {
  const [access, setAccess] = useState<PremiumAccessRecord | null>(null);
  const [status, setStatus] = useState<PremiumEntitlementStatus>("checking");
  const currentCheck = useRef<symbol | null>(null);

  const refresh = useCallback(async () => {
    const check = Symbol();
    currentCheck.current = check;
    const token = getAuthToken();
    if (!token) {
      setAccess(null);
      setStatus("inactive");
      currentCheck.current = null;
      return;
    }

    setStatus("checking");
    try {
      const confirmedAccess = await refreshPremiumAccessFromServer(token);
      if (currentCheck.current !== check || token !== getAuthToken()) return;
      setAccess(confirmedAccess);
      setStatus(confirmedAccess ? "active" : "inactive");
    } catch {
      if (currentCheck.current !== check) return;
      // Fail closed when durable entitlement cannot be confirmed.
      setAccess(null);
      setStatus("unavailable");
    } finally {
      if (currentCheck.current === check) currentCheck.current = null;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const syncAuth = () => void refresh();
    const syncStorage = (event: StorageEvent) => {
      if (isAccessStorageChange(event)) void refresh();
    };
    const syncPremium = () => {
      // Our own server response also updates the local access record.
      if (!currentCheck.current) void refresh();
    };
    window.addEventListener(AUTH_UPDATED_EVENT, syncAuth);
    window.addEventListener(PREMIUM_ACCESS_UPDATED_EVENT, syncPremium);
    window.addEventListener("storage", syncStorage);
    return () => {
      currentCheck.current = null;
      window.removeEventListener(AUTH_UPDATED_EVENT, syncAuth);
      window.removeEventListener(PREMIUM_ACCESS_UPDATED_EVENT, syncPremium);
      window.removeEventListener("storage", syncStorage);
    };
  }, [refresh]);

  return {
    access,
    hasPremiumAccess: status === "active" && Boolean(access),
    status,
    refresh
  };
}
