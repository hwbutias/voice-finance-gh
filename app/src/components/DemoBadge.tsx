import { LIVE } from "../live";

/** The amber "Demo Mode" label. Never shown in real mode, where nothing is a demo. */
export function DemoBadge({ label, className = "" }: { label: string; className?: string }) {
  if (LIVE) return null;
  return <span className={`rounded-full border border-warning/40 px-2 py-0.5 text-[0.6875rem] font-semibold text-warning uppercase ${className}`.trim()}>{label}</span>;
}
