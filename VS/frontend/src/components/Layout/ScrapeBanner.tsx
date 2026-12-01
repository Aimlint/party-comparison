import { Loader2, Square } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useScrape, type ScrapeJob } from "../../state/ScrapeContext";

/** Shown on every page while a scrape is running, so leaving Data Sources
 * never hides (or appears to end) a scrape. Its Stop button is the only
 * way to end one early. */
export function ScrapeBanner() {
  const { active } = useScrape();
  const location = useLocation();
  if (active.length === 0) return null;

  return (
    <div className="mx-6 mt-3 space-y-1 rounded-lg border border-navy/20 bg-navy-50 px-4 py-2 dark:border-navy-600 dark:bg-navy-900">
      {active.map((job) => (
        <ScrapeRow key={job.job_id} job={job} onDataSources={location.pathname === "/data-sources"} />
      ))}
    </div>
  );
}

export function StopScrapeButton({ job, compact = false }: { job: ScrapeJob; compact?: boolean }) {
  const { stop } = useScrape();
  const stopping = !!job.cancel_requested;
  const onStop = () => {
    if (!window.confirm(
      `Stop scraping ${job.meta.label ?? "this profile"}?\n\n` +
      "The browser window will close. Posts already collected are kept."
    )) return;
    stop(job.job_id);
  };
  return (
    <button
      onClick={onStop}
      disabled={stopping}
      className={`flex shrink-0 items-center gap-1 rounded-md bg-red-600 font-semibold text-white hover:bg-red-700 disabled:opacity-50 ${
        compact ? "px-3 py-1.5 text-xs" : "px-2.5 py-1 text-xs"
      }`}
    >
      <Square size={11} fill="currentColor" /> {stopping ? "Stopping..." : "Stop Scraping"}
    </button>
  );
}

function ScrapeRow({ job, onDataSources }: { job: ScrapeJob; onDataSources: boolean }) {
  const pcts = Object.values(job.progress ?? {}).filter((p): p is number => typeof p === "number");
  const pct = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
  return (
    <div className="flex items-center gap-3 text-xs">
      <Loader2 size={14} className="shrink-0 animate-spin text-navy dark:text-silver" />
      <span className="shrink-0 font-semibold text-dark dark:text-white">
        Scraping {job.meta.label ?? ""}
        {pct !== null ? ` · ${pct}%` : ""}
      </span>
      <span className="min-w-0 flex-1 truncate text-dark/60 dark:text-silver/60" title={job.status_message}>
        {job.status_message}
      </span>
      {!onDataSources && (
        <Link to="/data-sources" className="shrink-0 text-navy underline-offset-2 hover:underline dark:text-silver">
          Details
        </Link>
      )}
      <StopScrapeButton job={job} />
    </div>
  );
}
