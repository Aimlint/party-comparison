import { createContext, ReactNode, useContext, useEffect, useMemo } from "react";
import { useApi } from "../hooks/useApi";
import { api } from "../services/api";
import { fmtDate, fmtDateTime, fmtNum } from "../utils/format";
import { useFilters } from "./FilterContext";
import { useScrape } from "./ScrapeContext";

export interface PlatformCoverage {
  platform: "instagram" | "facebook";
  configured: boolean;
  has_data: boolean;
  runs_count: number;
  last_run: {
    run_id: string | null; started_at: string | null; finished_at: string | null;
    since: string | null; until: string | null; posts_scanned: number | null;
    comments_new: number | null; followers_raw: string | null; errors: string[];
  } | null;
  data_updated_at: string | null;
  requested_since: string | null;
  requested_until: string | null;
  earliest_post: string | null;
  latest_post: string | null;
  posts: number;
  comments: number;
  size_bytes: number;
  analysed_posts: number;
  analysed_comments: number;
  needs_analysis: boolean;
}

export interface Coverage {
  person_id: string;
  name: string;
  entity_type: string;
  has_data: boolean;
  needs_analysis: boolean;
  last_updated: string | null;
  analysed_at: string | null;
  platforms: Record<"instagram" | "facebook", PlatformCoverage>;
}

interface CoverageValue {
  coverage: Record<string, Coverage>;
  loading: boolean;
  reload: () => void;
}

const CoverageContext = createContext<CoverageValue | null>(null);

/** What is stored locally for every person/party (GET /api/data-sources/coverage),
 * shared by the comparison pickers, the header and Data Sources. Refetched
 * on refresh(), when a scrape finishes, and every 15s while one runs (the
 * scrapers save post by post, so counts grow during a scrape). */
export function CoverageProvider({ children }: { children: ReactNode }) {
  const { refreshKey } = useFilters();
  const { finishedCount, active } = useScrape();
  const { data, loading, reload } = useApi(
    () => api.get<{ coverage: Coverage[] }>("/data-sources/coverage"),
    [refreshKey, finishedCount],
  );
  const scraping = active.length > 0;
  useEffect(() => {
    if (!scraping) return;
    const t = setInterval(reload, 15000);
    return () => clearInterval(t);
  }, [scraping, reload]);

  const value = useMemo<CoverageValue>(() => ({
    coverage: Object.fromEntries((data?.coverage ?? []).map((c) => [c.person_id, c])),
    loading: loading && !data,
    reload,
  }), [data, loading, reload]);
  return <CoverageContext.Provider value={value}>{children}</CoverageContext.Provider>;
}

export function useCoverage(): CoverageValue {
  const ctx = useContext(CoverageContext);
  if (!ctx) throw new Error("useCoverage must be used inside <CoverageProvider>");
  return ctx;
}

export const PLATFORM_SHORT: Record<string, string> = { instagram: "IG", facebook: "FB" };

/** Platforms that actually have stored data. */
export function scrapedPlatforms(c: Coverage | undefined): PlatformCoverage[] {
  return c ? Object.values(c.platforms).filter((p) => p.has_data) : [];
}

/** One short line, e.g. "IG 50 posts · 18 Nov – 25 Nov · updated 25 Nov 15:42". */
export function coverageLine(c: Coverage | undefined): string {
  const plats = scrapedPlatforms(c);
  if (!c || plats.length === 0) return "No data scraped yet";
  const parts = plats.map((p) => {
    const span = p.earliest_post && p.latest_post ? ` · ${fmtDate(p.earliest_post)} – ${fmtDate(p.latest_post)}` : "";
    return `${PLATFORM_SHORT[p.platform]} ${fmtNum(p.posts)} posts${span}`;
  });
  return `${parts.join(" | ")} · updated ${fmtDateTime(c.last_updated)}`;
}

/** Short suffix for a native <option>: "— scraped 25 Nov" / "— no data". */
export function coverageSuffix(c: Coverage | undefined): string {
  if (!c) return "";
  if (!c.has_data) return " — no data";
  return ` — ${fmtDate(c.last_updated)}${c.needs_analysis ? " (not analysed)" : ""}`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
