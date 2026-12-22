"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, getAuthProfile } from "../lib/api";
import { getAuthToken } from "../lib/auth";
import { API_BASE_URL } from "../lib/config";
import { AuthDialog } from "./auth-dialog";

function printRoadmap() {
  // The browser's ordinary print shortcut should not emit the formatted plan.
  const root = document.documentElement;
  const reset = () => {
    delete root.dataset.tdfPrint;
    window.removeEventListener("afterprint", reset);
    window.removeEventListener("pagehide", reset);
    window.clearTimeout(timeout);
  };
  const timeout = window.setTimeout(reset, 60000);
  window.addEventListener("afterprint", reset);
  window.addEventListener("pagehide", reset);
  root.dataset.tdfPrint = "ready";
  try { window.print(); } catch (error) { reset(); throw error; }
}

async function getStudy(token: string) {
  const response = await fetch(`${API_BASE_URL}/api/v1/research/2027.csv`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error"
  });
  if (!response.ok) throw new ApiError("Download failed", response.status);
  if (!response.headers.get("content-type")?.startsWith("text/csv")) throw new Error();
  return response.blob();
}

export function StudyDownload({ kind, className }: { kind: "csv" | "pdf"; className?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const active = useRef(false);
  const csv = kind === "csv";
  const title = csv ? "Download research CSV" : "Download roadmap PDF";

  useEffect(() => () => { active.current = false; }, []);

  async function download() {
    if (active.current || !button.current) return;
    setMessage("");
    const token = getAuthToken();
    if (!token) { setOpen(true); return; }
    active.current = true;
    setBusy(true);
    try {
      const file = csv ? await getStudy(token) : null;
      if (!csv && !(await getAuthProfile(token)).id) throw new Error();
      if (!active.current || !button.current) return;
      if (getAuthToken() !== token) {
        setMessage("Your session changed. Choose download again.");
        return;
      }
      if (file) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = "India-DE-1000-Job-Descriptions-2026.csv";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      } else {
        printRoadmap();
      }
    } catch (error) {
      if (active.current && getAuthToken() === token && error instanceof ApiError && error.status === 401) {
        setOpen(true);
      } else {
        setMessage("Download unavailable. Please try again.");
      }
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return <>
    <button ref={button} type="button" className={className} aria-busy={busy} onClick={download}>
      {busy ? "Preparing…" : title}
    </button>
    {message && <span role="status">{message}</span>}
    {open && createPortal(<AuthDialog isOpen onClose={() => setOpen(false)} download={{
      title: "Sign in to download " + (csv ? "the CSV" : "your roadmap"),
      description: csv
        ? "A free account is enough. After Google sign-in, choose Download research CSV again."
        : "Free with your account. Choose Save as PDF in the print window. After Google sign-in, choose Download roadmap PDF again.",
      onSuccess: () => {
        setOpen(false);
        window.requestAnimationFrame(() => void download());
      }
    }} />, document.body)}
  </>;
}
