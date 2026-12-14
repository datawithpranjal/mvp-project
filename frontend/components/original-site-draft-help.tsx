"use client";

import { useEffect, useState } from "react";

export function useTheDataFoundryInOrigin() {
  const [isTheDataFoundryIn, setIsTheDataFoundryIn] = useState<boolean | null>(null);
  useEffect(() => {
    setIsTheDataFoundryIn(window.location.origin === "https://thedatafoundry.in");
  }, []);
  return isTheDataFoundryIn;
}

export function OriginalSiteDraftHelp() {
  const isTheDataFoundryIn = useTheDataFoundryInOrigin();
  if (!isTheDataFoundryIn) return null;

  return (
    <details className="panel mt-4 w-full rounded-2xl p-5 text-sm leading-6 text-slate-300">
      <summary className="cursor-pointer rounded-sm font-semibold text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-500">
        Looking for a draft from the old site?
      </summary>
      <p className="mt-3">
        Signing in won’t move a draft saved only in your browser. On the same device and browser profile, open the address you used and choose the same exercise. If you’re unsure, try both. Each link opens Practice in a new tab.
      </p>
      <div className="mt-3 flex flex-col items-start gap-2">
        <a href="https://datawithpranjal.com/labs" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="break-all rounded-sm font-semibold text-teal-200 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-500">
          datawithpranjal.com
        </a>
        <a href="https://www.datawithpranjal.com/labs" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="break-all rounded-sm font-semibold text-teal-200 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-500">
          www.datawithpranjal.com
        </a>
      </div>
    </details>
  );
}
