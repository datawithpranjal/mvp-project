"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  AUTH_UPDATED_EVENT,
  getAuthToken,
  getCurrentUser,
  logoutCurrentUser,
  type AuthUser
} from "../lib/auth";
import {
  PREMIUM_ACCESS_UPDATED_EVENT,
  getPremiumAccess,
  isAccessStorageChange,
  refreshPremiumAccessFromServer,
  type PremiumAccessRecord
} from "../lib/premium-access";
import { AuthDialog } from "./auth-dialog";
import { PracticeTabs } from "./practice-tabs";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader() {
  const pathname = usePathname();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [premiumAccess, setPremiumAccess] = useState<PremiumAccessRecord | null>(null);
  const [isAuthDialogOpen, setIsAuthDialogOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const lastPremiumStatusSyncToken = useRef<string | null>(null);
  const homeLinks = [
    ["Practice", "/labs"],
    ["Roadmap", "/roadmap"],
    ["Pricing", "/pricing"]
  ];
  const isHome = pathname === "/";
  const isPracticeRoute =
    pathname === "/labs" ||
    pathname.startsWith("/labs/") ||
    pathname === "/system-design";
  const isScenarioRoute =
    pathname === "/scenarios" || pathname.startsWith("/scenarios/");

  useEffect(() => {
    function syncState(shouldRefreshPremium: boolean = false) {
      setCurrentUser(getCurrentUser());
      const cachedPremiumAccess = getPremiumAccess();
      setPremiumAccess(cachedPremiumAccess);

      const token = getAuthToken();
      if (!token) lastPremiumStatusSyncToken.current = null;
      if (
        shouldRefreshPremium &&
        token &&
        !cachedPremiumAccess &&
        lastPremiumStatusSyncToken.current !== token
      ) {
        lastPremiumStatusSyncToken.current = token;
        refreshPremiumAccessFromServer(token)
          .then((serverPremiumAccess) => {
            if (token === getAuthToken()) setPremiumAccess(serverPremiumAccess);
          })
          .catch(() => {
            // Keep navigation usable if premium status cannot be refreshed.
          });
      }
    }

    const syncWithServer = () => syncState(true);
    const onStorage = (event: StorageEvent) => {
      if (isAccessStorageChange(event)) syncWithServer();
    };
    const syncLocalOnly = () => syncState(false);

    syncWithServer();
    window.addEventListener("storage", onStorage);
    window.addEventListener(AUTH_UPDATED_EVENT, syncWithServer);
    window.addEventListener(PREMIUM_ACCESS_UPDATED_EVENT, syncLocalOnly);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(AUTH_UPDATED_EVENT, syncWithServer);
      window.removeEventListener(PREMIUM_ACCESS_UPDATED_EVENT, syncLocalOnly);
    };
  }, []);

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-xl transition-colors ${
          premiumAccess
            ? "border-amber-300/25 bg-gradient-to-r from-slate-950/85 via-amber-950/25 to-slate-950/85"
            : "border-slate-800/80 bg-slate-950/70"
        }`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <Link href="/" className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-200">
              The Data Foundry
            </p>
          </Link>

          {isHome ? (
            <nav aria-label="Main" className="hidden items-center gap-8 text-sm font-semibold text-slate-200 lg:flex">
              {homeLinks.map(([label, href]) => (
                <Link key={href} href={href} className="py-2 hover:underline">{label}</Link>
              ))}
            </nav>
          ) : (
          <nav className="hidden items-center gap-4 text-sm font-semibold text-slate-300 lg:flex">
            <Link
              href="/scenarios"
              aria-current={isScenarioRoute ? "page" : undefined}
              className={`rounded-full px-4 py-2 transition ${
                isScenarioRoute
                  ? "bg-teal-300 text-slate-950"
                  : "border border-teal-300/30 bg-teal-300/10 text-teal-100 hover:border-teal-300/60 hover:bg-teal-300/15"
              }`}
            >
              Scenario Playground
            </Link>
            <div className="group relative">
              <Link
                href="/labs"
                aria-current={isPracticeRoute ? "page" : undefined}
                className={`rounded-full px-3 py-2 transition hover:bg-slate-900/80 hover:text-teal-100 ${
                  isPracticeRoute ? "text-teal-100" : ""
                }`}
              >
                Practice
              </Link>
              <div className="practice-menu invisible absolute left-0 top-full z-50 w-[340px] translate-y-2 rounded-3xl border p-3 opacity-0 transition group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
                <PracticeLink href="/labs" title="All Practice" detail="Choose a guided lab or practice track" />
                <PracticeLink href="/labs/sql" title="SQL Lab" detail="Interview SQL with real data and validation" />
                <PracticeLink href="/labs/python" title="Python Lab" detail="Data engineering Python practice" />
                <PracticeLink href="/labs/pyspark" title="PySpark Lab" detail="Spark code review and production fixes" />
                <PracticeLink href="/labs/airflow" title="Airflow Lab" detail="DAG incidents, retries, sensors, and backfills" />
                <PracticeLink href="/labs/aws" title="AWS Lab" detail="Service choices, architecture, security, and cost" />
                <PracticeLink href="/labs/data-modelling" title="Data Modelling Lab" detail="Free temporal reports and backdated correction practice" />
                <PracticeLink href="/system-design" title="System Design Studio" detail="Architecture trade-offs and interview framing" />
              </div>
            </div>
            <Link href="/roadmap" className="transition hover:text-teal-100">
              Roadmap
            </Link>
            <Link href="/pricing" className="transition hover:text-teal-100">
              Pricing
            </Link>
          </nav>
          )}

          {currentUser ? (
            <div className="flex shrink-0 items-center justify-end gap-2 sm:gap-3">
              <ThemeToggle />
              {premiumAccess ? (
                <span
                  role="img"
                  aria-label="Premium access active"
                  title="Premium access active"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-amber-300/35 bg-amber-300/10 px-3 text-amber-100 shadow-[0_0_24px_rgba(252,211,77,0.1)]"
                >
                  <PremiumCrownIcon />
                  <span className="hidden text-xs font-semibold uppercase tracking-[0.16em] xl:inline">
                    Premium
                  </span>
                </span>
              ) : null}
              <Link
                href="/dashboard"
                className={`hidden rounded-full px-4 py-2 text-sm font-semibold text-slate-950 transition sm:inline-flex ${
                  premiumAccess
                    ? "bg-amber-300 hover:bg-amber-200"
                    : "bg-teal-300 hover:bg-teal-200"
                }`}
              >
                Dashboard
              </Link>
              <Link
                href="/profile"
                aria-label={`Open profile for ${currentUser.name}`}
                title={`Profile: ${currentUser.name}`}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-700 text-slate-200 transition hover:border-teal-300/50 hover:bg-teal-300/10 hover:text-teal-100"
              >
                <ProfileIcon />
              </Link>
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={async () => {
                  setIsLoggingOut(true);
                  await logoutCurrentUser();
                  setIsLoggingOut(false);
                }}
                className="hidden rounded-full border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-rose-300/40 hover:text-rose-100 md:inline-flex"
              >
                {isLoggingOut ? "Logging out..." : "Logout"}
              </button>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((isOpen) => !isOpen)}
                aria-expanded={isMobileMenuOpen}
                aria-controls="mobile-navigation"
                aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-700 text-slate-200 lg:hidden"
              >
                <MenuIcon isOpen={isMobileMenuOpen} />
              </button>
            </div>
          ) : (
            <div className={isHome ? "flex shrink-0 items-center gap-1 sm:gap-3" : "flex items-center gap-3"}>
              <ThemeToggle />
              <button
                type="button"
                onClick={() => setIsAuthDialogOpen(true)}
                className="rounded-full bg-teal-300 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-teal-200"
              >
                {isHome ? "Log in" : "Log in / Sign up"}
              </button>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((isOpen) => !isOpen)}
                aria-expanded={isMobileMenuOpen}
                aria-controls="mobile-navigation"
                aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-700 text-slate-200 lg:hidden"
              >
                <MenuIcon isOpen={isMobileMenuOpen} />
              </button>
            </div>
          )}
        </div>
        {isMobileMenuOpen ? (
          <nav
            id="mobile-navigation"
            className="mx-auto grid max-w-7xl grid-cols-2 gap-2 px-4 pb-4 text-sm font-semibold text-slate-300 sm:px-8 lg:hidden"
          >
            {[
              ...(isHome ? [] : [["Scenario Playground", "/scenarios"]]),
              ...homeLinks,
              ...(currentUser
                ? [
                    ["Dashboard", "/dashboard"],
                    ["Profile", "/profile"]
                  ]
                : [])
            ].map(([label, href]) => (
              <Link
                key={href}
                href={href}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`rounded-2xl border px-4 py-3 transition ${
                  href === "/scenarios"
                    ? "border-teal-300/35 bg-teal-300/10 text-teal-100"
                    : "border-slate-800 bg-slate-950/35"
                }`}
              >
                {label}
              </Link>
            ))}
            {currentUser ? (
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={async () => {
                  setIsLoggingOut(true);
                  await logoutCurrentUser();
                  setIsLoggingOut(false);
                  setIsMobileMenuOpen(false);
                }}
                className="rounded-2xl border border-rose-300/20 bg-rose-300/5 px-4 py-3 text-left text-rose-100 md:hidden"
              >
                {isLoggingOut ? "Logging out..." : "Logout"}
              </button>
            ) : null}
          </nav>
        ) : null}
        {isPracticeRoute ? <PracticeTabs /> : null}
      </header>

      <AuthDialog isOpen={isAuthDialogOpen} onClose={() => setIsAuthDialogOpen(false)} />
    </>
  );
}

function MenuIcon({ isOpen }: { isOpen: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      className="h-5 w-5"
    >
      {isOpen ? (
        <>
          <path d="m6 6 12 12" />
          <path d="M18 6 6 18" />
        </>
      ) : (
        <>
          <path d="M4 7h16" />
          <path d="M4 12h16" />
          <path d="M4 17h16" />
        </>
      )}
    </svg>
  );
}

function PremiumCrownIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      <path d="m4 8 4 4 4-7 4 7 4-4-2 10H6L4 8Z" />
      <path d="M7 21h10" />
    </svg>
  );
}

function ProfileIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c.7-4 3.1-6 7-6s6.3 2 7 6" />
    </svg>
  );
}

function PracticeLink({
  href,
  title,
  detail
}: {
  href: string;
  title: string;
  detail: string;
}) {
  return (
    <Link
      href={href}
      className="block rounded-2xl px-4 py-3 transition hover:bg-teal-300/10"
    >
      <p className="text-sm font-semibold text-slate-100">{title}</p>
      <p className="mt-1 text-xs leading-5 text-slate-400">{detail}</p>
    </Link>
  );
}
