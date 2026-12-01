import { Layers, Trophy } from "lucide-react";
import { Section } from "../components/Layout/Section";
import { useState } from "react";
import { ContentDrawer } from "../components/ContentDrawer/ContentDrawer";
import { AsyncBoundary } from "../components/Loading/AsyncBoundary";
import { SelectPeoplePrompt } from "../components/EmptyState/SelectPeoplePrompt";
import { DataTable } from "../components/Tables/DataTable";
import { useApi } from "../hooks/useApi";
import { api } from "../services/api";
import { useFilters, type SelectedPerson } from "../state/FilterContext";
import { fmtDate, fmtNum } from "../utils/format";
import type { ContentItem } from "../types/api";

export default function Content() {
  const { filters, selected: people, ready, label } = useFilters();
  const [selected, setSelected] = useState<string | null>(null);

  const { data, loading, error, reload } = useApi<{ items: ContentItem[] }>(
    () => api.get("/content", {
      person_ids: filters.personIds, platform: filters.platform,
      content_type: filters.contentType, date_from: filters.dateFrom, date_to: filters.dateTo,
      sort_by: "engagement", sort_dir: "desc", page_size: 50,
    }),
    [filters.personIds.join(","), filters.platform, filters.contentType, filters.dateFrom],
    ready
  );

  if (!ready) return <SelectPeoplePrompt />;

  const distribution = distributionByType(data?.items ?? [], people);

  return (
    <AsyncBoundary loading={loading} error={error} onRetry={reload}>
      <div className="space-y-6">
        <Section title="Content mix" icon={Layers} tone="success" importance="high" description="Share of each content format per party -- the darker the cell, the bigger the share.">
        <div className="rounded-xl border border-silver border-t-[3px] border-t-emerald-500 bg-white p-4 shadow-card dark:bg-navy-900">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-dark/50">
                <th className="py-1">Type</th>
                {people.map((p) => (
                  <th key={p.id} className="py-1 text-right">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
                      {p.name} %
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {distribution.map((row) => (
                <tr key={row.type} className="border-t border-silver/30">
                  <td className="py-1.5 capitalize">{row.type}</td>
                  {people.map((p) => (
                    <td key={p.id} className="py-1.5 text-right">
                      <span
                        className="inline-block min-w-[3.5rem] rounded-md px-2 py-0.5 font-semibold"
                        style={{ backgroundColor: `${p.color}${Math.round(Math.min(1, Number(row.pct[p.id]) / 100) * 0.35 * 255).toString(16).padStart(2, "0")}` }}
                      >
                        {row.pct[p.id]}%
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </Section>

        <Section title="Top content" icon={Trophy} tone="warning" importance="medium" description="Every post in the period, sorted by engagement. Click a row to open it.">
          <DataTable
            rows={data?.items ?? []}
            keyFn={(r) => r.content_id}
            onRowClick={(r) => setSelected(r.content_id)}
            defaultSortKey="engagement"
            columns={[
              { key: "person", header: label.One, render: (r) => r.person_name, sortable: true, sortValue: (r) => r.person_name },
              { key: "platform", header: "Platform", render: (r) => <span className="capitalize">{r.platform}</span>, sortable: true, sortValue: (r) => r.platform },
              { key: "type", header: "Type", render: (r) => <span className="capitalize">{r.content_type}</span>, sortable: true, sortValue: (r) => r.content_type },
              { key: "date", header: "Date", render: (r) => fmtDate(r.published_at), sortable: true, sortValue: (r) => r.published_at },
              { key: "caption", header: "Caption", render: (r) => <span className="line-clamp-1 max-w-xs">{r.caption || "N/A"}</span> },
              { key: "likes", header: "Likes", render: (r) => fmtNum(r.likes), align: "right", sortable: true, sortValue: (r) => r.likes },
              { key: "comments", header: "Comments", render: (r) => fmtNum(r.comments_count), align: "right", sortable: true, sortValue: (r) => r.comments_count },
              { key: "engagement", header: "Engagement", render: (r) => fmtNum(r.engagement), align: "right", sortable: true, sortValue: (r) => r.engagement },
            ]}
          />
        </Section>
      </div>
      <ContentDrawer contentId={selected} onClose={() => setSelected(null)} />
    </AsyncBoundary>
  );
}

function distributionByType(items: ContentItem[], people: SelectedPerson[]) {
  const types = ["post", "reel", "video", "photo"];
  const byPerson = Object.fromEntries(people.map((p) => [p.id, items.filter((i) => i.person_id === p.id)]));
  return types.map((type) => ({
    type,
    pct: Object.fromEntries(people.map((p) => {
      const own = byPerson[p.id];
      return [p.id, own.length ? Math.round((own.filter((i) => i.content_type === type).length / own.length) * 100) : 0];
    })) as Record<string, number>,
  }));
}
