import { useEffect, useState } from "react";
import { Cpu, Monitor, ShieldCheck, Trash2, type LucideIcon } from "lucide-react";
import { TONES, type Tone } from "../components/Layout/tones";
import { api } from "../services/api";
import { fmtDateTime, fmtNum } from "../utils/format";
import { DATE_FORMAT_PRESETS, setDateFormat } from "../utils/dateFormat";
import { applyTheme } from "../utils/themeStore";

export default function SettingsPage() {
  const [settings, setSettings] = useState<any>(null);
  const [status, setStatus] = useState("");

  const load = () => api.get<any>("/settings").then(setSettings);
  useEffect(() => { load(); }, []);

  const update = async (patch: Record<string, unknown>) => {
    const updated = await api.put<any>("/settings", patch);
    setSettings(updated);
    // Takes effect immediately, app-wide -- see utils/dateFormat.ts. Every
    // date already on screen re-renders with the new pattern on next
    // paint, no reload needed.
    if (typeof patch.date_format === "string") setDateFormat(patch.date_format);
    if (typeof patch.theme === "string") applyTheme(patch.theme);
  };

  const loadDemo = async () => {
    setStatus("Generating demo dataset...");
    const result = await api.post<any>("/settings/demo-data");
    setStatus(`Demo dataset loaded: ${result.content_rows} content rows, ${result.comment_rows} comments.`);
    load();
  };

  const disableDemo = async () => {
    await api.post("/settings/demo-data/disable");
    setStatus("Demo mode disabled -- real scraped data will be shown.");
    load();
  };

  if (!settings) return null;

  return (
    <div className="max-w-2xl space-y-6">
      <Section title="Mode" icon={ShieldCheck} tone="primary">
        <div className={`rounded-md px-3 py-2 text-sm font-semibold ${settings.demo_mode ? "bg-gold/20 text-dark" : "bg-navy/10 text-navy"}`}>
          {settings.demo_mode ? "DEMO MODE" : "LOCAL ANALYSIS MODE"}
        </div>
        <div className="mt-3 flex gap-2">
          <button onClick={loadDemo} className="rounded-md border border-silver/80 px-3 py-1.5 text-xs font-medium hover:bg-silver/10">Load Demo Data</button>
          {settings.demo_mode && (
            <button onClick={disableDemo} className="rounded-md border border-silver/80 px-3 py-1.5 text-xs font-medium hover:bg-silver/10">Disable Demo Mode</button>
          )}
        </div>
        {status && <p className="mt-2 text-xs text-dark/60">{status}</p>}
      </Section>

      <RetentionSection
        days={settings.retention_days ?? 90}
        onSave={async (d) => { await update({ retention_days: d }); }}
        onLocalChange={(d) => setSettings({ ...settings, retention_days: d })}
      />

      <Section title="Analysis" icon={Cpu} tone="info">
        <Row label="Analysis batch size">
          <input type="number" className="w-24 rounded-md border border-silver/70 px-2 py-1 text-sm" value={settings.analysis_batch_size}
            onChange={(e) => setSettings({ ...settings, analysis_batch_size: Number(e.target.value) })}
            onBlur={(e) => update({ analysis_batch_size: Number(e.target.value) })} />
        </Row>
      </Section>

      <Section title="Display" icon={Monitor} tone="neutral">
        <Row label="Data directory"><span className="text-sm text-dark/60">{settings.data_directory}</span></Row>
        <Row label="Date format">
          <select className="rounded-md border border-silver/70 px-2 py-1 text-sm" value={settings.date_format}
            onChange={(e) => update({ date_format: e.target.value })}>
            {DATE_FORMAT_PRESETS.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </Row>
        <Row label="Theme">
          <select className="rounded-md border border-silver/70 px-2 py-1 text-sm" value={settings.theme}
            onChange={(e) => update({ theme: e.target.value })}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </Row>
        <Row label="Default comparison period (days)">
          <input type="number" className="w-24 rounded-md border border-silver/70 px-2 py-1 text-sm" value={settings.default_comparison_period_days}
            onChange={(e) => setSettings({ ...settings, default_comparison_period_days: Number(e.target.value) })}
            onBlur={(e) => update({ default_comparison_period_days: Number(e.target.value) })} />
        </Row>
        <Row label="Auto-refresh">
          <Toggle checked={!!settings.auto_refresh} onChange={(v) => update({ auto_refresh: v })} />
        </Row>
      </Section>
    </div>
  );
}

interface RetentionRun {
  ran_at: string; retention_days: number; enabled: boolean; cutoff?: string;
  posts: number; comments: number; runs: number; content_rows: number; comment_rows: number;
  per_person: Record<string, { posts: number; comments: number; runs: number }>;
  skipped: string[];
}

/** Automatic deletion of scraped data older than N days (backend:
 * app/storage/retention.py, runs at start-up and every few hours). */
function RetentionSection({
  days, onSave, onLocalChange,
}: { days: number; onSave: (d: number) => Promise<void>; onLocalChange: (d: number) => void }) {
  const [info, setInfo] = useState<{ retention_days: number; interval_hours: number; last_run: RetentionRun | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => api.get<any>("/settings/retention").then(setInfo).catch(() => {});
  useEffect(() => { load(); }, []);

  const save = async (d: number) => {
    if (info && d === info.retention_days) return;      // unchanged
    if (d > 0 && !window.confirm(
      `Automatically delete scraped posts published more than ${d} days ago?\n\n` +
      "Their comments and analysis results are deleted too. This runs right away and then every few hours, and cannot be undone."
    )) { if (info) onLocalChange(info.retention_days); return; }
    setBusy(true);
    try { await onSave(d); await load(); setMsg(""); } finally { setBusy(false); }
  };

  const runNow = async () => {
    setBusy(true);
    try {
      const r = await api.post<RetentionRun>("/settings/retention/run");
      setMsg(r.posts || r.runs ? `Deleted ${fmtNum(r.posts)} posts, ${fmtNum(r.comments)} comments, ${fmtNum(r.runs)} scrape runs.` : "Nothing older than the limit -- nothing deleted.");
      await load();
    } catch (e: any) {
      setMsg(`Cleanup failed: ${e.message}`);
    } finally { setBusy(false); }
  };

  const last = info?.last_run;
  return (
    <Section title="Data Retention" icon={Trash2} tone="danger">
      <Row label="Delete data older than (days)">
        <div className="flex items-center gap-2">
          <input
            type="number" min={0} max={3650} disabled={busy}
            className="w-24 rounded-md border border-silver/70 px-2 py-1 text-sm"
            value={days}
            onChange={(e) => onLocalChange(Math.max(0, Number(e.target.value) || 0))}
            onBlur={(e) => save(Math.max(0, Number(e.target.value) || 0))}
          />
          <button
            onClick={runNow} disabled={busy || days === 0}
            className="rounded-md border border-silver/80 px-3 py-1 text-xs font-medium hover:bg-silver/10 disabled:opacity-40"
          >
            {busy ? "Working..." : "Clean up now"}
          </button>
        </div>
      </Row>
      <p className="mt-1 text-xs text-dark/50">
        {days > 0
          ? `Scraped posts published more than ${days} days ago -- with their comments, scrape-run records and analysis results -- are deleted automatically when the app starts and every ${info?.interval_hours ?? 6} hours. Scraping further back than ${days} days keeps those posts only until the next cleanup. Set 0 to keep everything.`
          : "Automatic deletion is off -- all scraped data is kept."}
      </p>
      {last && last.enabled && (
        <p className="mt-2 text-xs text-dark/60">
          Last cleanup {fmtDateTime(last.ran_at)}:{" "}
          {last.posts || last.runs
            ? `removed ${fmtNum(last.posts)} posts, ${fmtNum(last.comments)} comments, ${fmtNum(last.runs)} scrape runs` +
              ` (${Object.keys(last.per_person).join(", ")})`
            : "nothing was old enough to delete"}
          {last.skipped.length > 0 && ` · skipped while scraping: ${last.skipped.join(", ")}`}
        </p>
      )}
      {msg && <p className="mt-1 text-xs text-navy">{msg}</p>}
    </Section>
  );
}

/** A settings card, colour-coded by what it controls (tones.ts): red for
 * settings that delete data, cyan for analysis, grey for display. */
function Section({
  title, children, icon: Icon, tone = "neutral",
}: { title: string; children: React.ReactNode; icon?: LucideIcon; tone?: Tone }) {
  const t = TONES[tone];
  return (
    <div className={`rounded-xl border border-silver border-l-4 bg-white p-4 shadow-card transition-shadow duration-150 ease-smooth hover:shadow-card-hover dark:bg-navy-900 ${t.cardLeft}`}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-dark dark:text-white">
        {Icon && (
          <span className={`flex h-7 w-7 items-center justify-center rounded-md ${t.tile}`}>
            <Icon size={14} strokeWidth={2.25} />
          </span>
        )}
        {title}
      </h3>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-dark/70">{label}</span>
      {children}
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className={`h-5 w-9 rounded-full transition-colors ${checked ? "bg-navy" : "bg-silver"}`}
    >
      <span className={`block h-4 w-4 translate-y-0.5 rounded-full bg-white transition-transform ${checked ? "translate-x-4" : "translate-x-0.5"}`} />
    </button>
  );
}
