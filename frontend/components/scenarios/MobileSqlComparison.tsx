"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { CodeBlock } from "./CodeBlock";

const TARGET_COLUMNS = ["order_id", "paid_amount", "refunded_amount", "net_revenue"];
const TARGET_LABELS = ["Order ID", "Paid amount", "Refunded amount", "Net revenue"];

export function parseComparisonTarget(code: string): string[][] | null {
  const [columns, ...rows] = code.trim().split(/\r?\n/).filter(Boolean).map((line) => line.trim().split(/\s+/));
  if (!columns || columns.join("|") !== TARGET_COLUMNS.join("|") || rows.length === 0 ||
      rows.some((row) => row.length !== TARGET_COLUMNS.length) ||
      new Set(rows.map((row) => row[0])).size !== rows.length) return null;
  return rows;
}

export function MobileExpectedComparison({ code }: { code: string }) {
  const rows = parseComparisonTarget(code);
  if (!rows) return <CodeBlock title="Expected result" code={code} />;

  return (
    <div>
      <div className="rounded-3xl border border-slate-800 bg-slate-950/70 sm:hidden">
        <div className="border-b border-slate-800 px-5 py-3">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Expected result</p>
        </div>
        <div className="space-y-3 p-3">
          {rows.map((row) => (
            <dl key={row[0]} aria-label={`Expected result for order ${row[0]}`} className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-800 bg-slate-950/40 p-3">
              {TARGET_LABELS.map((label, index) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs leading-5 text-slate-400">{label}</dt>
                  <dd className="mt-0.5 font-mono text-base leading-6 text-slate-100">{row[index]}</dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
      </div>
      <div className="hidden sm:block"><CodeBlock title="Expected result" code={code} /></div>
    </div>
  );
}

export function MobileResultScrollArea({ enabled, label, children }: { enabled: boolean; label: string; children: ReactNode }) {
  return enabled ? <MeasuredMobileScrollArea label={label}>{children}</MeasuredMobileScrollArea> : <div className="overflow-x-auto">{children}</div>;
}

function MeasuredMobileScrollArea({ label, children }: { label: string; children: ReactNode }) {
  const areaRef = useRef<HTMLDivElement>(null);
  const cueId = useId();
  const [needsScroll, setNeedsScroll] = useState(false);

  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const update = () => setNeedsScroll(window.innerWidth < 640 && area.scrollWidth > area.clientWidth + 1);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    update();
    observer?.observe(area);
    if (area.firstElementChild) observer?.observe(area.firstElementChild);
    window.addEventListener("resize", update);
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
  }, [children]);

  return (
    <>
      {needsScroll ? <p id={cueId} className="border-b border-slate-800 px-4 py-2 text-xs leading-5 text-slate-300">Scroll for all columns. Swipe or use ← and →.</p> : null}
      <div
        ref={areaRef}
        role={needsScroll ? "region" : undefined}
        aria-label={needsScroll ? label : undefined}
        aria-describedby={needsScroll ? cueId : undefined}
        tabIndex={needsScroll ? 0 : undefined}
        className={needsScroll ? "overflow-x-auto overscroll-x-contain focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--accent)]" : "overflow-x-auto"}
      >
        {children}
      </div>
    </>
  );
}
