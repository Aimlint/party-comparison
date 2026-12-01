import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, CircleSlash, PlayCircle } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useToast } from "../Toast/ToastProvider";
import { useFilters } from "../../state/FilterContext";
import { PLATFORM_SHORT, scrapedPlatforms, useCoverage, type Coverage } from "../../state/CoverageContext";
import { runAnalysis } from "../../state/ScrapeContext";
import { fmtDate, fmtDateTime, fmtNum } from "../../utils/format";

/** Header row on every comparison page: for each selected person/party,
 * whether data has been scraped, when, for which period, and whether it
 * has been analysed -- with a details table one click away. */
export function CoverageStrip() {
  const { selected, refresh } = useFilters();
  const { coverage } = useCoverage();
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  if (selected.length === 0) return null;

  const rows = selected.map((s) => ({ sel: s, cov: coverage[s.id] }));
  const missing = rows.filter((r) => r.cov && !r.cov.has_data);
  const stale = rows.filter((r) => r.cov?.needs_analysis);

  return (
    <div className="text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="w-20 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-dark/40 dark:text-silver/50">Data</span>
        {rows.map(({ sel, cov }) => (
          <span
            key={sel.id}
            title={cov ? tooltip(cov) : "Loading..."}
            className="flex items-center gap-1 rounded-full border border-silver/70 bg-white px-2 py-0.5 dark:border-navy-600 dark:bg-navy-800"
          >
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: sel.color }} />
            <span className="font-semibold text-dark/80 dark:text-white">{sel.name}</span>
            <StatusIcon cov={cov} />
            <span className="text-dark/50 dark:text-silver/60">{chipText(cov)}</span>
          </span>
        ))}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-0.5 font-medium text-navy/70 hover:text-navy dark:text-silver/70 dark:hover:text-white"
        >
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {open ? "Hide details" : "Details"}
        </button>
      </div>

      {(missing.length > 0 || stale.length > 0) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-[5.75rem] text-[11px]">
          {missing.length > 0 && (
            <span className="text-red-600 dark:text-red-400">
              No data for {missing.map((r) => r.sel.name).join(", ")} -- scrape {missing.length === 1 ? "it" : "them"} under{" "}
              <Link to="/data-sources" className="underline">Data Sources</Link>.
            </span>
          )}
          {stale.length > 0 && (
            <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
              New data not analysed yet for {stale.map((r) => r.sel.name).join(", ")} -- charts don't include it.
              <button
                type="button"
                onClick={() => runAnalysis(toast, refresh, navigate)}
                className="flex items-center gap-1 rounded-md bg-navy px-2 py-0.5 font-semibold text-white hover:bg-navy/90"
              >
                <PlayCircle size={11} /> Run Analysis
              </button>
            </span>
          )}
        </div>
      )}

      {open && <CoverageTable rows={rows} />}
    </div>
  );
}

function StatusIcon({ cov }: { cov: Coverage | undefined }) {
  if (!cov) return null;
  if (!cov.has_data) return <CircleSlash size={12} className="text-red-500" />;
  if (cov.needs_analysis) return <AlertTriangle size={12} className="text-amber-500" />;
  return <CheckCircle2 size={12} className="text-emerald-500" />;
}

function chipText(cov: Coverage | undefined): string {
  if (!cov) return "";
  if (!cov.has_data) return "not scraped";
  const plats = scrapedPlatforms(cov);
  const posts = plats.reduce((n, p) => n + p.posts, 0);
  return `${fmtNum(posts)} posts · ${fmtDate(cov.last_updated)}${cov.needs_analysis ? " · not analysed" : ""}`;
}

function tooltip(cov: Coverage): string {
  if (!cov.has_data) return "Nothing has been scraped for this profile yet.";
  return scrapedPlatforms(cov).map((p) =>
    `${p.platform}: ${p.posts} posts, ${p.comments} comments\n` +
    `  posts dated ${fmtDate(p.earliest_post)} – ${fmtDate(p.latest_post)}\n` +
    `  last scraped ${fmtDateTime(p.last_run?.finished_at ?? p.data_updated_at)}`,
  ).join("\n");
}

function CoverageTable({ rows }: { rows: { sel: { id: string; name: string; color: string }; cov: Coverage | undefined }[] }) {
  return (
    <div className="mt-2 overflow-x-auto rounded-lg border border-silver/60 bg-white dark:border-navy-700 dark:bg-navy-900">
      <table className="w-full min-w-[880px] text-xs">
        <thead>
          <tr className="bg-silver/10 text-left text-[10px] uppercase text-dark/50 dark:text-silver/50">
            <th className="px-2 py-1.5">Name</th>
            <th className="px-2 py-1.5">Platform</th>
            <th className="px-2 py-1.5">Last scraped</th>
            <th className="px-2 py-1.5" title="The date range the scraper was asked to cover, across all runs">Requested period</th>
            <th className="px-2 py-1.5" title="Dates of the oldest and newest post actually collected">Posts dated</th>
            <th className="px-2 py-1.5 text-right">Posts</th>
            <th className="px-2 py-1.5 text-right">Comments</th>
            <th className="px-2 py-1.5">Followers</th>
            <th className="px-2 py-1.5 text-right">Runs</th>
            <th className="px-2 py-1.5">Analysis</th>
          </tr>
        </thead>
        <tbody>
          {rows.flatMap(({ sel, cov }) => {
            const plats = cov ? Object.values(cov.platforms).filter((p) => p.has_data || p.configured) : [];
            if (!cov || plats.length === 0) {
              return [(
                <tr key={sel.id} className="border-t border-silver/30 dark:border-navy-700">
                  <td className="px-2 py-1.5 font-semibold"><Dot color={sel.color} />{sel.name}</td>
                  <td colSpan={9} className="px-2 py-1.5 text-dark/40">{cov ? "No platform configured" : "Loading..."}</td>
                </tr>
              )];
            }
            return plats.map((p, i) => (
              <tr key={`${sel.id}-${p.platform}`} className="border-t border-silver/30 dark:border-navy-700 dark:text-silver/80">
                <td className="px-2 py-1.5 font-semibold">{i === 0 && <><Dot color={sel.color} />{sel.name}</>}</td>
                <td className="px-2 py-1.5">{PLATFORM_SHORT[p.platform]}</td>
                {!p.has_data ? (
                  <td colSpan={8} className="px-2 py-1.5 text-dark/40">Not scraped yet</td>
                ) : (
                  <>
                    <td className="px-2 py-1.5">
                      {fmtDateTime(p.last_run?.finished_at ?? p.data_updated_at)}
                      {p.last_run?.errors?.length ? <span className="ml-1 text-red-600" title={p.last_run.errors.join("\n")}>⚠ errors</span> : null}
                    </td>
                    <td className="px-2 py-1.5">{p.requested_since ? `${fmtDate(p.requested_since)} – ${fmtDate(p.requested_until)}` : "—"}</td>
                    <td className="px-2 py-1.5">{p.earliest_post ? `${fmtDate(p.earliest_post)} – ${fmtDate(p.latest_post)}` : "—"}</td>
                    <td className="px-2 py-1.5 text-right">{fmtNum(p.posts)}</td>
                    <td className="px-2 py-1.5 text-right">{fmtNum(p.comments)}</td>
                    <td className="px-2 py-1.5">{p.last_run?.followers_raw || "—"}</td>
                    <td className="px-2 py-1.5 text-right">{p.runs_count}</td>
                    <td className="px-2 py-1.5">
                      {p.needs_analysis
                        ? <span className="text-amber-700 dark:text-amber-400">Pending ({fmtNum(p.analysed_posts)} of {fmtNum(p.posts)} posts in charts)</span>
                        : <span className="text-emerald-700 dark:text-emerald-400">Up to date</span>}
                    </td>
                  </>
                )}
              </tr>
            ));
          })}
        </tbody>
      </table>
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: color }} />;
}
