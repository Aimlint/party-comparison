import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "../components/Toast/ToastProvider";
import { api } from "../services/api";
import { useFilters } from "./FilterContext";

/** A scrape job as the backend reports it (GET /api/scrape/status|active). */
export interface ScrapeJob {
  job_id: string;
  kind: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  status_message: string;
  progress: Record<string, number | null>;
  result: any;
  error: string | null;
  cancel_requested?: boolean;
  meta: { label?: string; person_ids?: string[]; platforms?: string[]; days?: number | null };
}

interface ScrapeContextValue {
  /** Scrape jobs still queued or running. */
  active: ScrapeJob[];
  /** The running job for one person/party, if any. */
  jobFor: (personId: string) => ScrapeJob | undefined;
  /** Last finished summary per person, kept until the next scrape. */
  lastResult: Record<string, string>;
  start: (personId: string, personName: string, platforms: string[], days: number) => Promise<void>;
  stop: (jobId: string) => Promise<void>;
  /** Bumped whenever a scrape finishes, so data pages can reload. */
  finishedCount: number;
}

const ScrapeContext = createContext<ScrapeContextValue | null>(null);
const TERMINAL = ["completed", "failed", "cancelled"];
const POLL_MS = 1500;

/**
 * Tracks scrape jobs for the whole app instead of inside one page.
 *
 * Before this, the polling loop and status text lived in the Data Sources
 * page: switching to any other section unmounted it, so the progress
 * vanished, the "Start Scraping" button came back as if nothing was
 * running, and starting again launched a second browser against the same
 * logged-in session. Now the scrape keeps running and keeps being tracked
 * on every page (see ScrapeBanner); on load the app also asks the backend
 * for any scrape already in flight, so even a browser refresh picks it up.
 * The only way to end a scrape early is the explicit Stop button.
 */
export function ScrapeProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { refresh } = useFilters();
  const [jobs, setJobs] = useState<Record<string, ScrapeJob>>({});
  const [lastResult, setLastResult] = useState<Record<string, string>>({});
  const [finishedCount, setFinishedCount] = useState(0);
  // Read inside the poll loop without restarting it on every render.
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const handlers = useRef({ toast, navigate, refresh });
  handlers.current = { toast, navigate, refresh };

  const finish = useCallback((job: ScrapeJob) => {
    const { toast, navigate, refresh } = handlers.current;
    const summary = summarizeResult(job);
    const label = job.meta.label ?? "scrape";
    setLastResult((r) => {
      const next = { ...r };
      for (const pid of job.meta.person_ids ?? []) next[pid] = summary;
      return next;
    });
    setFinishedCount((n) => n + 1);
    refresh();
    const anySucceeded = job.result && Object.values(job.result).some((r: any) => r?.ok === true);
    if (job.status === "cancelled") {
      toast.show({
        kind: "info", title: `Scraping stopped -- ${label}`,
        message: "Posts collected before the stop were kept.",
        // Partial data was saved, so analysing it is still worthwhile.
        action: { label: "Run Analysis", onClick: () => runAnalysis(toast, refresh, navigate) },
      });
      return;
    }
    toast.show({
      kind: job.status === "failed" ? "error" : anySucceeded ? "success" : "error",
      title: `Scraping finished -- ${label}`,
      message: summary,
      action: anySucceeded ? { label: "Run Analysis", onClick: () => runAnalysis(toast, refresh, navigate) } : undefined,
    });
  }, []);

  // Pick up scrapes already running on the backend (started before a
  // refresh, or in another tab).
  useEffect(() => {
    api.get<{ jobs: ScrapeJob[] }>("/scrape/active")
      .then(({ jobs }) => setJobs((cur) => {
        const next = { ...cur };
        for (const j of jobs) next[j.job_id] = j;
        return next;
      }))
      .catch(() => {});
  }, []);

  const hasActive = Object.keys(jobs).length > 0;
  useEffect(() => {
    if (!hasActive) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const ids = Object.keys(jobsRef.current);
      const updates = await Promise.all(ids.map(async (id) => {
        try {
          return await api.get<ScrapeJob>(`/scrape/status/${id}`);
        } catch {
          // Backend restarted (jobs are in memory) or unreachable: keep the
          // last known state and try again next tick rather than pretending
          // the scrape stopped.
          return null;
        }
      }));
      if (cancelled) return;
      const fresh = updates.filter((j): j is ScrapeJob => !!j && !!jobsRef.current[j.job_id]);
      const done = fresh.filter((j) => TERMINAL.includes(j.status));
      setJobs((cur) => {
        const next = { ...cur };
        for (const job of fresh) {
          if (!next[job.job_id]) continue;
          if (TERMINAL.includes(job.status)) delete next[job.job_id];
          else next[job.job_id] = { ...job, cancel_requested: job.cancel_requested || next[job.job_id].cancel_requested };
        }
        return next;
      });
      done.forEach(finish);
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [hasActive, finish]);

  const start = useCallback(async (personId: string, personName: string, platforms: string[], days: number) => {
    const { job_id } = await api.post<{ job_id: string }>("/scrape/start", {
      person_id: personId, platforms, days, headed: true,
    });
    setLastResult((r) => { const next = { ...r }; delete next[personId]; return next; });
    setJobs((cur) => ({
      ...cur,
      [job_id]: {
        job_id, kind: "scrape", status: "queued", progress: {}, result: null, error: null,
        status_message: `Starting scrape (last ${days} day${days === 1 ? "" : "s"}; a browser window may open)...`,
        meta: { label: personName, person_ids: [personId], platforms, days },
      },
    }));
  }, []);

  const stop = useCallback(async (jobId: string) => {
    setJobs((cur) => cur[jobId]
      ? { ...cur, [jobId]: { ...cur[jobId], cancel_requested: true, status_message: "Stopping..." } }
      : cur);
    try {
      await api.post(`/scrape/stop/${jobId}`);
    } catch (e: any) {
      handlers.current.toast.show({ kind: "error", title: "Could not stop scraping", message: e.message });
    }
  }, []);

  const value = useMemo<ScrapeContextValue>(() => {
    const active = Object.values(jobs);
    return {
      active,
      jobFor: (pid) => active.find((j) => j.meta.person_ids?.includes(pid)),
      lastResult, start, stop, finishedCount,
    };
  }, [jobs, lastResult, start, stop, finishedCount]);

  return <ScrapeContext.Provider value={value}>{children}</ScrapeContext.Provider>;
}

export function useScrape(): ScrapeContextValue {
  const ctx = useContext(ScrapeContext);
  if (!ctx) throw new Error("useScrape must be used inside <ScrapeProvider>");
  return ctx;
}

export function summarizeResult(job: ScrapeJob): string {
  if (job.status === "failed") return `Failed: ${job.error ?? "unknown error"}`;
  const result = job.result;
  const parts: string[] = [];
  if (result && typeof result === "object") {
    for (const [platform, r] of Object.entries<any>(result)) {
      if (r?.ok === true) parts.push(`${platform}: succeeded`);
      else if (r?.ok === false) parts.push(`${platform}: ${r.error ?? "failed"}`);
    }
  }
  if (job.status === "cancelled") return parts.length ? `Stopped by user · ${parts.join(" · ")}` : "Stopped by user.";
  return parts.length ? parts.join(" · ") : "Completed.";
}

/** Runs ingestion + classification and reports back with a toast. Lives
 * here (not in a page) so it also survives navigating away. */
export async function runAnalysis(
  toast: ReturnType<typeof useToast>, onDone: () => void, navigate: ReturnType<typeof useNavigate>,
) {
  toast.show({ kind: "info", title: "Running analysis...", message: "Normalizing data and classifying comments." });
  let job_id: string;
  try {
    ({ job_id } = await api.post<{ job_id: string }>("/analysis/run", { skip_nlp: false }));
  } catch (e: any) {
    toast.show({ kind: "error", title: "Analysis failed to start", message: e.message });
    return;
  }
  const tick = async () => {
    let job: any;
    try {
      job = await api.get<any>(`/scrape/status/${job_id}`);
    } catch {
      setTimeout(tick, POLL_MS);
      return;
    }
    if (job.status === "completed" || job.status === "failed") {
      onDone();
      if (job.status === "completed") {
        const ingestion = job.result?.ingestion;
        toast.show({
          kind: "success", title: "Analysis complete",
          message: ingestion ? `${ingestion.content_rows} content rows, ${ingestion.comments_rows} comments processed.` : undefined,
          action: { label: "View Comparison", onClick: () => navigate("/comparison") },
        });
      } else {
        toast.show({ kind: "error", title: "Analysis failed", message: job.error ?? undefined });
      }
      return;
    }
    setTimeout(tick, POLL_MS);
  };
  tick();
}
