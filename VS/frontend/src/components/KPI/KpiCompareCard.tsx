import type { CSSProperties } from "react";
import type { LucideIcon } from "lucide-react";
import { Search } from "lucide-react";
import { TONES, type Tone } from "../Layout/tones";
import { readableColor } from "../../utils/theme";

/** One party's value on a KPI card. */
export interface KpiValue {
  id: string;
  name: string;
  color: string;
  /** Formatted value ("N/A" when missing). */
  value: string;
  /** The underlying number, when known. */
  raw?: number | null;
}

/** The core multi-party KPI tile (Overview/Activity): uppercase label, an
 * amber icon tile, and every selected party's value. "N/A" is rendered by
 * the caller, never invented here.
 *
 * Two parties sit side by side, split by a divider -- the first on the left,
 * the second right-aligned -- each name in its party colour. Three or more
 * are listed one per row.
 *
 * When `onProof` is given, the whole card opens the calculation evidence. */
export function KpiCompareCard({
  label,
  values,
  sublabel,
  icon: Icon,
  onProof,
  tone,
}: {
  label: string;
  values: KpiValue[];
  sublabel?: string;
  icon?: LucideIcon;
  onProof?: () => void;
  /** Icon tile colour; amber unless overridden. */
  tone?: Tone;
  /** Kept for callers; the card no longer ranks values. */
  lowerIsBetter?: boolean;
}) {
  const t = TONES[tone ?? "primary"];
  const pair = values.length === 2;

  return (
    <div
      role={onProof ? "button" : undefined}
      tabIndex={onProof ? 0 : undefined}
      onClick={onProof}
      onKeyDown={onProof ? (e) => (e.key === "Enter" || e.key === " ") && onProof() : undefined}
      className={`group flex flex-col rounded-xl bg-white p-5 shadow-card transition-all duration-150 ease-smooth hover:-translate-y-0.5 hover:shadow-card-hover dark:bg-navy-900 ${
        onProof ? "cursor-pointer" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold uppercase tracking-wide text-dark/60 dark:text-silver/60">{label}</div>
          {sublabel && <div className="truncate text-xs text-dark/45 dark:text-silver/45">{sublabel}</div>}
        </div>
        {Icon && (
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 ${t.tile} group-hover:scale-105`}>
            <Icon size={18} strokeWidth={2} />
          </div>
        )}
      </div>

      {pair ? (
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-end gap-3">
          <PartyValue v={values[0]} align="left" />
          <span className="h-9 w-px self-center bg-silver dark:bg-navy-700" aria-hidden />
          <PartyValue v={values[1]} align="right" />
        </div>
      ) : (
        <div className="mt-4 space-y-1.5">
          {values.map((v) => (
            <div key={v.id} className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[13px] font-medium text-[color:var(--pc)] dark:text-silver/80" style={{ "--pc": readableColor(v.color) } as CSSProperties} title={v.name}>
                {v.name}
              </span>
              <span className="shrink-0 text-base font-bold text-navy dark:text-white">{v.value}</span>
            </div>
          ))}
        </div>
      )}

      {onProof && (
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-center gap-1 border-t border-silver pt-2.5 text-xs text-dark/40 transition-colors group-hover:text-navy dark:border-navy-700 dark:text-silver/40 dark:group-hover:text-silver">
            <Search size={11} /> View calculation
          </div>
        </div>
      )}
    </div>
  );
}

function PartyValue({ v, align }: { v: KpiValue; align: "left" | "right" }) {
  return (
    <div className={`min-w-0 ${align === "right" ? "text-right" : ""}`}>
      <div className="truncate text-[13px] font-medium text-[color:var(--pc)] dark:text-silver/80" style={{ "--pc": readableColor(v.color) } as CSSProperties} title={v.name}>
        {v.name}
      </div>
      <div className="truncate text-[22px] font-bold leading-tight text-navy dark:text-white">{v.value}</div>
    </div>
  );
}
