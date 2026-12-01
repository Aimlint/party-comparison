import { Section } from "../components/Layout/Section";
import { BarChart3, ClipboardList, Database, Flag, History, Layers, Pencil, PlayCircle, Plus, RefreshCw, Trash2, UploadCloud, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { StopScrapeButton } from "../components/Layout/ScrapeBanner";
import { useNavigate } from "react-router-dom";
import { useToast } from "../components/Toast/ToastProvider";
import { useApi } from "../hooks/useApi";
import { api } from "../services/api";
import { ENTITY_LABELS, MAX_PEOPLE, useFilters, type EntityLabel } from "../state/FilterContext";
import { useScrape } from "../state/ScrapeContext";
import { fmtBytes, useCoverage, type Coverage, type PlatformCoverage } from "../state/CoverageContext";
import type { EntityType, PersonConfig } from "../types/api";
import { fmtDate, fmtDateTime, fmtNum } from "../utils/format";

interface DataSourceRow {
  person_id: string; person_name: string; platform: string; profile_url: string | null;
  entity_type?: EntityType;
  last_scraped: string | null; content_count: number; comments_count: number;
  status: string; errors: string[];
  earliest_post: string | null; latest_post: string | null; days_of_content: number | null;
  scrape_window_since: string | null; scrape_window_until: string | null;
}

export default function DataSources() {
  const toast = useToast();
  const navigate = useNavigate();
  const { data: people, reload: reloadPeople } = useApi<PersonConfig[]>(() => api.get("/profiles"), []);
  const { data: sources, reload: reloadSources } = useApi<{ demo_mode: boolean; sources: DataSourceRow[] }>(
    () => api.get("/data-sources"), []
  );
  const [jobStatus, setJobStatus] = useState<string>("");
  const [historyFor, setHistoryFor] = useState<{ id: string; name: string } | null>(null);
  const { refresh, compareEntities } = useFilters();
  // Parties only -- people comparison was removed.
  const tab: EntityType = "party";
  const label = ENTITY_LABELS[tab];
  // Only party configs are shown; any older person configs stay hidden.
  const tabEntities = (people ?? []).filter((p) => (p.entity_type ?? "person") === tab);
  const tabSources = (sources?.sources ?? []).filter((r) => (r.entity_type ?? "person") === tab);

  // Reload this page AND the shared pickers (header, comparison pages).
  const reloadAll = () => { reloadPeople(); reloadSources(); refresh(); };

  // A scrape finishing (tracked app-wide by ScrapeContext, so it may have
  // been started before this page was opened) refreshes the status table.
  const { finishedCount } = useScrape();
  const seenFinished = useRef(finishedCount);
  useEffect(() => {
    if (finishedCount === seenFinished.current) return;
    seenFinished.current = finishedCount;
    reloadPeople(); reloadSources();
  }, [finishedCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const runAnalysis = async () => {
    setJobStatus("Starting analysis...");
    const { job_id } = await api.post<{ job_id: string }>("/analysis/run", { skip_nlp: false });
    pollAnalysis(job_id, setJobStatus, reloadAll, toast, navigate);
  };

  const forceReanalyze = async () => {
    // Bypasses the analysis cache (data/analysis/nlp_cache.json) so every
    // comment is re-classified from scratch instead of reusing whatever was
    // cached before -- the way to pick up keyword-list changes for comments
    // that were already analyzed.
    if (!window.confirm(
      "Force re-analyze ALL comments, ignoring cached results?\n\n" +
      "This re-runs theme and issue classification for every comment. " +
      "This can take a while on a large dataset."
    )) return;
    setJobStatus("Starting forced re-analysis...");
    const { job_id } = await api.post<{ job_id: string }>("/analysis/run", { skip_nlp: false, force_reanalyze: true });
    pollAnalysis(job_id, setJobStatus, reloadAll, toast, navigate);
  };

  return (
    <div className="space-y-6">
      {sources?.demo_mode && (
        <div className="rounded-md border border-gold/60 bg-gold/10 px-4 py-2 text-xs font-semibold text-dark">
          DEMO MODE is active -- data shown across the app is synthetic. Disable it in Settings once you have real scraped data.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-lg font-semibold text-dark dark:text-white">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gold text-dark btn-primary-glow">
            <Flag size={19} />
          </span>
          Party Configuration
          <span className="rounded-full bg-navy-100 px-2 py-0.5 text-xs font-semibold text-navy">{tabEntities.length}</span>
        </h2>
        <div className="flex gap-2">
          <button onClick={reloadAll} className="flex items-center gap-1 rounded-md border border-silver/80 px-3 py-1.5 text-xs font-medium hover:bg-silver/10">
            <RefreshCw size={13} /> Refresh
          </button>
          <button onClick={runAnalysis} className="flex items-center gap-1 rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy/90">
            <PlayCircle size={13} /> Run Analysis
          </button>
          <button onClick={forceReanalyze} title="Ignore cached results and re-classify every comment's theme and issues"
            className="flex items-center gap-1 rounded-md border border-navy/60 px-3 py-1.5 text-xs font-semibold text-navy hover:bg-navy/10">
            <RefreshCw size={13} /> Force Reanalyze
          </button>
        </div>
      </div>
      {jobStatus && <div className="rounded-md bg-navy/5 px-3 py-2 text-xs text-navy">{jobStatus}</div>}

      <CompareBar
        entities={tabEntities}
        label={label}
        onCompare={(ids) => { compareEntities("party", ids); navigate("/overview"); }}
      />

      <AddPersonForm key={tab} entityType={tab} label={label} onAdded={reloadAll} />

      <div className="space-y-4">
        {tabEntities.length === 0 && (
          <div className="rounded-xl border border-dashed border-silver p-6 text-center text-xs text-dark/50">
            No parties yet. Add each political party with its official Instagram / Facebook page URL, then scrape each one.
          </div>
        )}
        {tabEntities.map((person) => (
          <PersonCard key={person.id} person={person} label={label} onChanged={reloadAll} toast={toast} onViewHistory={setHistoryFor} />
        ))}
      </div>

      <ScrapeHistoryDrawer personId={historyFor?.id ?? null} personName={historyFor?.name ?? ""} onClose={() => setHistoryFor(null)} />

      <Section title="Data source status" icon={ClipboardList} tone="info" importance="medium" description="Every party and platform: when it was last scraped, what period its posts cover, and whether anything went wrong.">
        <div className="overflow-x-auto rounded-xl border border-silver border-t-[3px] border-t-cyan-500 bg-white shadow-card dark:bg-navy-900">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-cyan-100 bg-cyan-50/60 text-left text-xs uppercase text-dark/55 dark:border-navy-700 dark:bg-navy-800">
                <th className="px-3 py-2">{label.One}</th><th className="px-3 py-2">Platform</th>
                <th className="px-3 py-2">Last Scraped</th>
                <th className="px-3 py-2">Data Timeline</th>
                <th className="px-3 py-2 text-right">Content</th>
                <th className="px-3 py-2 text-right">Comments</th><th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {tabSources.map((row, i) => (
                <tr key={i} className="border-t border-silver/30">
                  <td className="px-3 py-2">{row.person_name}</td>
                  <td className="px-3 py-2 capitalize">{row.platform}</td>
                  <td className="px-3 py-2">{fmtDateTime(row.last_scraped)}</td>
                  <td className="px-3 py-2"><DataTimeline row={row} /></td>
                  <td className="px-3 py-2 text-right">{fmtNum(row.content_count)}</td>
                  <td className="px-3 py-2 text-right">{fmtNum(row.comments_count)}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={row.status} />
                    {row.errors.length > 0 && <div className="mt-0.5 text-[10px] text-red-600">{row.errors.slice(0, 1).join("; ")}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

/** How many days of real posts were actually collected -- distinct from
 * the --since/--until window that was *requested* of the scraper (shown
 * on hover): a person who posts less often than the window allows will
 * show a narrower span here, which is a fact about them, not a scraper
 * failure. */
function DataTimeline({ row }: { row: DataSourceRow }) {
  if (!row.earliest_post || !row.latest_post) {
    return <span className="text-xs text-dark/30">N/A</span>;
  }
  const requested = row.scrape_window_since && row.scrape_window_until
    ? `Requested window: ${fmtDate(row.scrape_window_since)} – ${fmtDate(row.scrape_window_until)}`
    : undefined;
  return (
    <div title={requested}>
      <div className="text-xs text-dark/80">
        {fmtDate(row.earliest_post)} – {fmtDate(row.latest_post)}
      </div>
      <div className="text-[10px] text-dark/40">
        {row.days_of_content !== null ? `${fmtNum(row.days_of_content)} day${row.days_of_content === 1 ? "" : "s"} of posts` : ""}
      </div>
    </div>
  );
}

interface ScrapeRun {
  run_id: string; platform: string; since: string | null; until: string | null;
  started_at: string | null; finished_at: string | null;
  followers: number | null; followers_raw: string | null;
  posts_scanned: number | null; comments_new: number | null; errors: string[];
}

/** Every scrape run ever recorded for one person, both platforms -- not
 * just the single "last scraped" timestamp the summary table shows.
 * Backed by GET /api/data-sources/{person_id}/history. */
function ScrapeHistoryDrawer({
  personId, personName, onClose,
}: { personId: string | null; personName: string; onClose: () => void }) {
  const { data, loading, error } = useApi<{ runs: ScrapeRun[] }>(
    () => api.get(`/data-sources/${personId}/history`),
    [personId],
    !!personId
  );

  if (!personId) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <div className="h-full w-full max-w-2xl overflow-y-auto bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 flex items-center justify-between border-b border-silver/60 bg-white px-5 py-3">
          <div>
            <h2 className="text-sm font-semibold text-dark">Scrape History — {personName}</h2>
            <div className="text-xs text-dark/50">Every recorded run, newest first</div>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-silver/20"><X size={18} /></button>
        </div>

        {loading && <div className="p-5 text-sm text-dark/50">Loading...</div>}
        {error && <div className="p-5 text-sm text-red-600">{error}</div>}

        {data && (
          <div className="space-y-3 p-5">
            {data.runs.length === 0 ? (
              <div className="rounded-md border border-dashed border-silver p-6 text-center text-xs text-dark/40">
                No scrape runs recorded yet for this person.
              </div>
            ) : (
              data.runs.map((run) => (
                <div key={run.run_id} className="rounded-xl border border-silver/60 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold capitalize text-dark">{run.platform}</span>
                    <span className="text-[10px] text-dark/40">{run.run_id}</span>
                  </div>
                  <div className="mt-1 text-xs text-dark/60">
                    Requested window: {fmtDate(run.since)} – {fmtDate(run.until)}
                  </div>
                  <div className="text-xs text-dark/60">
                    Ran: {fmtDateTime(run.started_at)} → {fmtDateTime(run.finished_at)}
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-[10px] uppercase text-dark/40">Followers</div>
                      <div className="font-semibold text-dark">{run.followers_raw ?? fmtNum(run.followers)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase text-dark/40">Posts Scanned</div>
                      <div className="font-semibold text-dark">{fmtNum(run.posts_scanned)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase text-dark/40">New Comments</div>
                      <div className="font-semibold text-dark">{fmtNum(run.comments_new)}</div>
                    </div>
                  </div>
                  {run.errors?.length > 0 && (
                    <div className="mt-2 rounded-md bg-red-50 p-2 text-[11px] text-red-700">
                      {run.errors.slice(0, 3).join("; ")}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    loaded: "bg-emerald-100 text-emerald-700", partial: "bg-amber-100 text-amber-700",
    not_loaded: "bg-silver/40 text-dark/60", not_configured: "bg-silver/20 text-dark/40",
  };
  const label: Record<string, string> = {
    loaded: "Loaded", partial: "Partial", not_loaded: "Not Loaded", not_configured: "Not Configured",
  };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${styles[status] ?? ""}`}>{label[status] ?? status}</span>;
}

/** Party tab only: jump straight to comparing every configured party. */
function CompareBar({
  entities, label, onCompare,
}: {
  entities: PersonConfig[]; label: EntityLabel; onCompare: (ids: string[]) => void;
}) {
  return (
    <div className="rounded-xl border border-navy/20 bg-navy/5 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Layers size={16} className="text-navy" />
        <div className="mr-auto">
          <div className="text-sm font-semibold text-dark">Compare all {label.many}</div>
          <div className="text-xs text-dark/50">
            {entities.length} {entities.length === 1 ? label.one : label.many} configured.
            Compare up to {MAX_PEOPLE} at once on Overview, Report and every Analysis page.
          </div>
        </div>
        <button
          disabled={entities.length < 2}
          onClick={() => onCompare(entities.map((p) => p.id))}
          title={entities.length < 2 ? `Add at least two ${label.many}` : `Open Overview comparing ${Math.min(entities.length, MAX_PEOPLE)} ${label.many}`}
          className="flex items-center gap-1 rounded-md border border-navy/60 bg-white px-3 py-1.5 text-xs font-semibold text-navy hover:bg-navy/10 disabled:opacity-40"
        >
          <BarChart3 size={13} /> Compare All {label.Many}
        </button>
      </div>
    </div>
  );
}

function AddPersonForm({ onAdded, entityType, label }: { onAdded: () => void; entityType: EntityType; label: EntityLabel }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [ig, setIg] = useState("");
  const [fb, setFb] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await api.post("/profiles", { name, entity_type: entityType, instagram_url: ig || null, facebook_url: fb || null });
      setName(""); setIg(""); setFb(""); setOpen(false);
      onAdded();
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 rounded-md border border-dashed border-navy/40 px-3 py-2 text-xs font-semibold text-navy hover:bg-navy/5">
        <Plus size={14} /> Add {label.One}
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-silver bg-white p-4 shadow-card transition-shadow duration-150 ease-smooth hover:shadow-card-hover">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <input className="rounded-md border border-silver/70 px-2 py-1.5 text-sm" placeholder={entityType === "party" ? "Party name (e.g. Bharatiya Janata Party)" : "Full name"} value={name} onChange={(e) => setName(e.target.value)} />
        <input className="rounded-md border border-silver/70 px-2 py-1.5 text-sm" placeholder={entityType === "party" ? "Party's Instagram URL" : "Instagram URL"} value={ig} onChange={(e) => setIg(e.target.value)} />
        <input className="rounded-md border border-silver/70 px-2 py-1.5 text-sm" placeholder={entityType === "party" ? "Party's Facebook page URL" : "Facebook URL"} value={fb} onChange={(e) => setFb(e.target.value)} />
      </div>
      <div className="mt-3 flex gap-2">
        <button disabled={saving} onClick={submit} className="rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Save {label.One}</button>
        <button onClick={() => setOpen(false)} className="rounded-md border border-silver px-3 py-1.5 text-xs">Cancel</button>
      </div>
    </div>
  );
}

function PersonCard({
  person, label, onChanged, toast, onViewHistory,
}: {
  person: PersonConfig; label: EntityLabel; onChanged: () => void; toast: ReturnType<typeof useToast>;
  onViewHistory: (person: { id: string; name: string }) => void;
}) {
  const [importDir, setImportDir] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(person.name);
  const [ig, setIg] = useState(person.instagram_url ?? "");
  const [fb, setFb] = useState(person.facebook_url ?? "");
  const [saving, setSaving] = useState(false);
  // The scrape's --days window -- previously hardcoded to 30 with no way
  // to change it from the UI at all.
  const [days, setDays] = useState(30);
  const [deleting, setDeleting] = useState(false);
  const { deselect } = useFilters();
  // Scrape state lives app-wide (ScrapeContext), not in this card: leaving
  // the page must not lose track of -- or appear to end -- a running scrape.
  const scrape = useScrape();
  const runningJob = scrape.jobFor(person.id);
  const otherRunning = !runningJob && scrape.active.length > 0;
  const lastResult = scrape.lastResult[person.id];

  const deletePerson = async () => {
    const ok = window.confirm(
      `Delete ${label.one} "${person.name}" and ALL of its data?

` +
      "This permanently removes their profile, every scraped post and comment, " +
      "scrape history and analysis results. This cannot be undone."
    );
    if (!ok) return;
    setDeleting(true);
    try {
      await api.del(`/profiles/${person.id}`);
      // Don't leave a deleted person/party selected in either comparison mode.
      deselect(person.id);
      toast.show({ kind: "success", title: `${label.One} deleted`, message: `${person.name} and all its data were removed.` });
      onChanged();
    } catch (e: any) {
      toast.show({ kind: "error", title: "Delete failed", message: e.message });
    } finally {
      setDeleting(false);
    }
  };

  const saveEdit = async () => {
    setSaving(true);
    try {
      await api.put(`/profiles/${person.id}`, { name, instagram_url: ig || null, facebook_url: fb || null });
      setEditing(false);
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  // Only scrape platforms that actually have a URL configured -- e.g. a
  // person who doesn't use Facebook shouldn't have a Facebook scrape
  // attempted (and fail) just because "Start Scraping" used to hardcode both.
  const configuredPlatforms = [
    person.instagram_url ? "instagram" : null,
    person.facebook_url ? "facebook" : null,
  ].filter((p): p is string => p !== null);

  const startScrape = async (platforms: string[]) => {
    setStatus("");
    try {
      await scrape.start(person.id, person.name, platforms, days);
    } catch (e: any) {
      setStatus(`Failed to start: ${e.message}`);
    }
  };

  const importExisting = async (platform: string) => {
    const source_dir = importDir[platform];
    if (!source_dir) return;
    setStatus(`Importing ${platform} data...`);
    try {
      await api.post("/scrape/import", { person_id: person.id, platform, source_dir });
      setStatus(`Imported ${platform} data from ${source_dir}.`);
      onChanged();
    } catch (e: any) {
      setStatus(`Import failed: ${e.message}`);
    }
  };

  return (
    <div className="rounded-xl border border-silver bg-white p-4 shadow-card transition-shadow duration-150 ease-smooth hover:shadow-card-hover">
      {editing ? (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input className="rounded-md border border-silver/70 px-2 py-1.5 text-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder={label.one === "party" ? "Party name" : "Full name"} />
            <input className="rounded-md border border-silver/70 px-2 py-1.5 text-sm" value={ig} onChange={(e) => setIg(e.target.value)} placeholder="Instagram URL" />
            <input className="rounded-md border border-silver/70 px-2 py-1.5 text-sm" value={fb} onChange={(e) => setFb(e.target.value)} placeholder="Facebook URL" />
          </div>
          <div className="flex gap-2">
            <button disabled={saving} onClick={saveEdit} className="rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Save</button>
            <button onClick={() => setEditing(false)} className="flex items-center gap-1 rounded-md border border-silver px-3 py-1.5 text-xs"><X size={12} /> Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-semibold text-dark">
              {label.one === "party" && <Flag size={13} className="text-navy/60" />}
              {person.name}
            </div>
            <div className="text-xs text-dark/40">
              {person.instagram_url ?? "No Instagram URL"} · {person.facebook_url ?? "No Facebook URL"}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setEditing(true)} className="flex items-center gap-1 rounded-md border border-silver/80 px-3 py-1.5 text-xs font-medium hover:bg-silver/10">
              <Pencil size={12} /> Edit
            </button>
            <button onClick={() => onViewHistory({ id: person.id, name: person.name })} className="flex items-center gap-1 rounded-md border border-silver/80 px-3 py-1.5 text-xs font-medium hover:bg-silver/10">
              <History size={12} /> History
            </button>
            <button
              onClick={deletePerson}
              disabled={deleting || !!runningJob}
              title={runningJob ? "Stop the running scrape first" : "Delete this profile and all of its stored data"}
              className="flex items-center gap-1 rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 size={12} /> {deleting ? "Deleting..." : "Delete Profile"}
            </button>
            <label className="flex items-center gap-1.5 text-xs text-dark/60" title="How many days back to scrape from today">
              Days
              <input
                type="number" min={1} max={365} value={days}
                onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 rounded-md border border-silver/70 px-2 py-1.5 text-xs"
              />
            </label>
            {runningJob ? (
              <StopScrapeButton job={runningJob} compact />
            ) : (
              <button
                disabled={configuredPlatforms.length === 0 || otherRunning}
                onClick={() => startScrape(configuredPlatforms)}
                title={
                  configuredPlatforms.length === 0 ? "Add an Instagram or Facebook URL first"
                    : otherRunning ? `Another scrape is running (${scrape.active[0].meta.label ?? ""}) -- stop it or wait for it to finish`
                    : `Scrapes: ${configuredPlatforms.join(", ")}`
                }
                className="flex items-center gap-1 rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy/90 disabled:opacity-40"
              >
                <PlayCircle size={13} /> Start Scraping{configuredPlatforms.length === 1 ? ` (${configuredPlatforms[0]} only)` : ""}
              </button>
            )}
          </div>
        </div>
      )}

      <StoredData person={person} busy={!!runningJob} onChanged={onChanged} toast={toast} />

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(["instagram", "facebook"] as const).map((platform) => (
          <div key={platform} className="flex items-center gap-2 rounded-md border border-silver/50 p-2">
            <input
              className="flex-1 min-w-0 rounded border border-silver/60 px-2 py-1 text-xs"
              placeholder={`Existing ${platform} output folder path`}
              value={importDir[platform] ?? ""}
              onChange={(e) => setImportDir((d) => ({ ...d, [platform]: e.target.value }))}
            />
            <button onClick={() => importExisting(platform)} className="flex shrink-0 items-center gap-1 rounded-md border border-silver/80 px-2 py-1 text-xs hover:bg-silver/10">
              <UploadCloud size={12} /> Load Existing
            </button>
          </div>
        ))}
      </div>
      {runningJob && (
        <div className="mt-2 text-xs text-navy">
          {runningJob.cancel_requested ? "Stopping..." : `${runningJob.status}: ${runningJob.status_message}`}
        </div>
      )}
      {!runningJob && lastResult && <div className="mt-2 text-xs text-dark/60">{lastResult}</div>}
      {status && <div className="mt-2 text-xs text-dark/60">{status}</div>}
    </div>
  );
}

/** What is stored on this machine for one person/party, per platform --
 * counts, posting period, when it was scraped, disk size -- with a way to
 * delete it (one platform or everything) while keeping the profile. */
function StoredData({
  person, busy, onChanged, toast,
}: { person: PersonConfig; busy: boolean; onChanged: () => void; toast: ReturnType<typeof useToast> }) {
  const { coverage, reload } = useCoverage();
  const [deleting, setDeleting] = useState<string | null>(null);
  const cov: Coverage | undefined = coverage[person.id];
  if (!cov) return null;
  const stored = Object.values(cov.platforms).filter((p) => p.has_data);

  const remove = async (platform: string | null) => {
    const what = platform ? `${platform} data` : "ALL scraped data";
    const counts = (platform ? stored.filter((p) => p.platform === platform) : stored)
      .map((p) => `${p.platform}: ${fmtNum(p.posts)} posts, ${fmtNum(p.comments)} comments`).join("\n");
    if (!window.confirm(
      `Delete ${what} for "${person.name}"?\n\n${counts}\n\n` +
      "The raw scraped files and their analysed results are permanently removed from this machine. " +
      "The profile itself is kept, so you can scrape it again later. This cannot be undone."
    )) return;
    setDeleting(platform ?? "all");
    try {
      await api.del(`/data-sources/${person.id}/data${platform ? `?platform=${platform}` : ""}`);
      toast.show({ kind: "success", title: "Data deleted", message: `${what} for ${person.name} was removed.` });
      reload();
      onChanged();
    } catch (e: any) {
      toast.show({ kind: "error", title: "Delete failed", message: e.message });
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="mt-3 rounded-md border border-silver/50 bg-silver/5 p-2">
      <div className="mb-1 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-dark/50">
          <Database size={12} /> Stored data
          {cov.needs_analysis && (
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal text-amber-700">
              not analysed yet
            </span>
          )}
        </div>
        {stored.length > 1 && (
          <button
            disabled={busy || deleting !== null}
            onClick={() => remove(null)}
            title={busy ? "Stop the running scrape first" : undefined}
            className="flex items-center gap-1 rounded-md border border-red-200 px-2 py-0.5 text-[11px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
          >
            <Trash2 size={11} /> {deleting === "all" ? "Deleting..." : "Delete all data"}
          </button>
        )}
      </div>
      {stored.length === 0 ? (
        <div className="text-xs text-dark/40">Nothing scraped yet.</div>
      ) : (
        <div className="space-y-1">
          {stored.map((p) => (
            <StoredRow key={p.platform} p={p} busy={busy || deleting !== null}
              deleting={deleting === p.platform} onDelete={() => remove(p.platform)} />
          ))}
        </div>
      )}
    </div>
  );
}

function StoredRow({ p, busy, deleting, onDelete }: { p: PlatformCoverage; busy: boolean; deleting: boolean; onDelete: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-dark/70">
      <span className="w-20 font-semibold capitalize text-dark">{p.platform}</span>
      <span>{fmtNum(p.posts)} posts · {fmtNum(p.comments)} comments</span>
      <span title="Dates of the oldest and newest post collected">
        posts dated {fmtDate(p.earliest_post)} – {fmtDate(p.latest_post)}
      </span>
      {p.requested_since && (
        <span className="text-dark/45" title="The period the scraper was asked to cover, across all runs">
          requested {fmtDate(p.requested_since)} – {fmtDate(p.requested_until)}
        </span>
      )}
      <span className="text-dark/45">
        last scraped {fmtDateTime(p.last_run?.finished_at ?? p.data_updated_at)} · {p.runs_count} run{p.runs_count === 1 ? "" : "s"}
      </span>
      {p.last_run?.followers_raw && <span className="text-dark/45">{p.last_run.followers_raw} followers</span>}
      <span className="text-dark/45">{fmtBytes(p.size_bytes)}</span>
      <button
        disabled={busy}
        onClick={onDelete}
        title={busy ? "Stop the running scrape first" : `Delete stored ${p.platform} data (keeps the profile)`}
        className="ml-auto flex items-center gap-1 rounded-md border border-red-200 px-2 py-0.5 text-[11px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
      >
        <Trash2 size={11} /> {deleting ? "Deleting..." : `Delete ${p.platform} data`}
      </button>
    </div>
  );
}

async function pollAnalysis(
  jobId: string, setStatus: (s: string) => void, onDone: () => void,
  toast: ReturnType<typeof useToast>, navigate: ReturnType<typeof useNavigate>,
) {
  const tick = async () => {
    const job = await api.get<any>(`/scrape/status/${jobId}`);
    setStatus(`${job.status}: ${job.status_message ?? ""}`);
    if (job.status === "completed" || job.status === "failed") {
      onDone();
      if (job.status === "completed") {
        const ingestion = job.result?.ingestion;
        toast.show({
          kind: "success",
          title: "Analysis complete",
          message: ingestion ? `${ingestion.content_rows} content rows, ${ingestion.comments_rows} comments processed.` : undefined,
          action: { label: "View Comparison", onClick: () => navigate("/comparison") },
        });
      } else {
        toast.show({ kind: "error", title: "Analysis failed", message: job.error ?? undefined });
      }
      return;
    }
    setTimeout(tick, 1500);
  };
  tick();
}
