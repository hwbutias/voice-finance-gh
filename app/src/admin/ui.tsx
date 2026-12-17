import { useCallback, useEffect, useState } from "react";
import type { StaffRole } from "../../../src/admin/roles.js";

export const ROLE_LABEL: Record<StaffRole, string> = {
  super_admin: "Super administrator",
  operations: "Operations administrator",
  compliance: "Compliance officer",
  fraud_analyst: "Fraud analyst",
  support: "Support officer",
  finance: "Finance officer",
  technical: "Technical administrator",
  auditor: "Auditor (read-only)",
};


export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" }) : "—";

export const card = "rounded-2xl border border-line bg-surface p-5";
export const btn = "min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
export const primary = "min-h-11 rounded-xl bg-brand px-4 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function useLoad<T>(load: () => Promise<{ ok: true; body: T } | { ok: false; message: string }>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const r = await load();
    if (r.ok) {
      setData(r.body);
      setError(null);
    } else setError(r.message);
  }, [load]);
  useEffect(() => void reload(), [reload]);
  return { data, error, reload };
}

export const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
      {text}
    </p>
  ) : null;
