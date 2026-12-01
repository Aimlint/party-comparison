import { createContext, useContext } from "react";

/** Colour language of the dashboard. Each section of a page gets a tone that
 * says WHAT KIND of information it holds, and an importance that says how
 * much it matters (how strongly it is tinted):
 *
 *   primary (purple) -- headline numbers / the main verdict
 *   info    (navy)   -- trends over time, what people say
 *   success (green)  -- breakdowns, composition, strengths
 *   warning (amber)  -- top / standout content, things to look at
 *   danger  (red)    -- destructive or risky settings
 *   neutral (grey)   -- reference detail
 *
 * Class strings are spelled out in full so Tailwind's scanner keeps them. */
export type Tone = "primary" | "info" | "success" | "warning" | "danger" | "neutral";
export type Importance = "high" | "medium" | "low";

export interface ToneClasses {
  /** Section background for each importance level. */
  panel: Record<Importance, string>;
  /** Thin vertical accent bar at the section's left edge. */
  bar: string;
  /** Icon tile (soft background + coloured icon). */
  tile: string;
  /** Solid icon tile, for hover / emphasis. */
  tileSolid: string;
  /** Coloured text. */
  text: string;
  /** Small solid pill (e.g. the "Key" badge). */
  badge: string;
  /** Coloured top edge of cards inside the section. */
  cardTop: string;
  /** Coloured left edge (settings cards). */
  cardLeft: string;
  /** Raw hex, for SVG / inline styles. */
  hex: string;
}

export const TONES: Record<Tone, ToneClasses> = {
  // Purple -- headline numbers / main verdict.
  primary: {
    panel: {
      high: "border-gold-200 bg-gradient-to-br from-gold-100 via-gold-50 to-white dark:border-gold/30 dark:from-gold/15 dark:via-navy-900 dark:to-navy-900",
      medium: "border-gold-100 bg-gold-50/60 dark:border-gold/20 dark:bg-gold/[0.05]",
      low: "border-silver bg-white dark:border-navy-700 dark:bg-navy-900/40",
    },
    bar: "bg-brand",
    tile: "bg-brand-50 text-brand dark:bg-brand/20 dark:text-brand-300",
    tileSolid: "bg-brand text-white",
    text: "text-brand-600 dark:text-brand-300",
    badge: "bg-brand text-white",
    cardTop: "border-t-brand",
    cardLeft: "border-l-brand",
    hex: "#7B4DFF",
  },
  // Navy -- trends over time, what people say.
  info: {
    panel: {
      high: "border-navy-100 bg-gradient-to-br from-navy-50 to-white dark:border-navy-600 dark:from-navy-800 dark:to-navy-900",
      medium: "border-navy-100 bg-navy-50/60 dark:border-navy-700 dark:bg-navy-900/60",
      low: "border-silver bg-white dark:border-navy-700 dark:bg-navy-900/40",
    },
    bar: "bg-navy dark:bg-navy-300",
    tile: "bg-navy-50 text-navy dark:bg-navy-700 dark:text-white",
    tileSolid: "bg-navy text-white",
    text: "text-navy dark:text-white",
    badge: "bg-navy text-white",
    cardTop: "border-t-navy",
    cardLeft: "border-l-navy",
    hex: "#1E1B3A",
  },
  // Green -- breakdowns, composition.
  success: {
    panel: {
      high: "border-emerald-100 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-500/30 dark:from-emerald-500/10 dark:to-navy-900",
      medium: "border-emerald-100/80 bg-emerald-50/40 dark:border-emerald-500/20 dark:bg-emerald-500/[0.05]",
      low: "border-silver bg-white dark:border-navy-700 dark:bg-navy-900/40",
    },
    bar: "bg-emerald-500",
    tile: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    tileSolid: "bg-emerald-500 text-white",
    text: "text-emerald-700 dark:text-emerald-300",
    badge: "bg-emerald-500 text-white",
    cardTop: "border-t-emerald-500",
    cardLeft: "border-l-emerald-500",
    hex: "#2BA84A",
  },
  // Amber -- top / standout content.
  warning: {
    panel: {
      high: "border-amber-200 bg-gradient-to-br from-amber-50 to-white dark:border-amber-500/30 dark:from-amber-500/10 dark:to-navy-900",
      medium: "border-amber-100 bg-amber-50/50 dark:border-amber-500/20 dark:bg-amber-500/[0.05]",
      low: "border-silver bg-white dark:border-navy-700 dark:bg-navy-900/40",
    },
    bar: "bg-amber-500",
    tile: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    tileSolid: "bg-amber-500 text-white",
    text: "text-amber-700 dark:text-amber-300",
    badge: "bg-amber-500 text-white",
    cardTop: "border-t-amber-500",
    cardLeft: "border-l-amber-500",
    hex: "#F59E0B",
  },
  // Red -- destructive / risky.
  danger: {
    panel: {
      high: "border-rose-100 bg-gradient-to-br from-rose-50 to-white dark:border-rose-500/30 dark:from-rose-500/10 dark:to-navy-900",
      medium: "border-rose-100/80 bg-rose-50/40 dark:border-rose-500/20 dark:bg-rose-500/[0.05]",
      low: "border-silver bg-white dark:border-navy-700 dark:bg-navy-900/40",
    },
    bar: "bg-rose-500",
    tile: "bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
    tileSolid: "bg-rose-500 text-white",
    text: "text-rose-600 dark:text-rose-300",
    badge: "bg-rose-500 text-white",
    cardTop: "border-t-rose-500",
    cardLeft: "border-l-rose-500",
    hex: "#E5484D",
  },
  // Grey -- reference detail.
  neutral: {
    panel: {
      high: "border-zinc-200 bg-gradient-to-br from-zinc-50 to-white dark:border-navy-600 dark:from-navy-800 dark:to-navy-900",
      medium: "border-silver bg-zinc-50/50 dark:border-navy-700 dark:bg-navy-900/60",
      low: "border-silver bg-white dark:border-navy-700 dark:bg-navy-900/40",
    },
    bar: "bg-zinc-300",
    tile: "bg-navy-50 text-navy-500 dark:bg-navy-700 dark:text-silver/70",
    tileSolid: "bg-zinc-600 text-white",
    text: "text-zinc-600 dark:text-silver/70",
    badge: "bg-zinc-600 text-white",
    cardTop: "border-t-zinc-300",
    cardLeft: "border-l-zinc-300",
    hex: "#9E9E9E",
  },
};

/** The tone of the Section a card sits in -- cards pick it up automatically. */
export const ToneContext = createContext<Tone>("primary");
export const useTone = () => TONES[useContext(ToneContext)];
