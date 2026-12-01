import { createContext, ReactNode, useContext, useMemo, useState } from "react";
import { useApi } from "../hooks/useApi";
import { api } from "../services/api";
import type { EntityType, GlobalFilters, PersonConfig } from "../types/api";
import { personColor } from "../utils/theme";

/** Most people/parties one comparison can include. Matches MAX_COMPARE_PEOPLE
 * in backend/app/routers/people_params.py -- keep both in sync. */
export const MAX_PEOPLE = 20;
/** Fewest people a comparison page needs before it fetches anything. */
export const MIN_PEOPLE = 2;

/** One selected person, resolved for display: real name + their slot color. */
export interface SelectedPerson {
  id: string;
  name: string;
  color: string;
}

/** Wording for the active comparison mode, so pages never hardcode "person". */
export interface EntityLabel {
  one: string;   // "person" | "party"
  many: string;  // "people" | "parties"
  One: string;   // "Person" | "Party"
  Many: string;  // "People" | "Parties"
}

export const ENTITY_LABELS: Record<EntityType, EntityLabel> = {
  person: { one: "person", many: "people", One: "Person", Many: "People" },
  party: { one: "party", many: "parties", One: "Party", Many: "Parties" },
};

interface FilterContextValue {
  filters: GlobalFilters;
  setFilters: (patch: Partial<GlobalFilters>) => void;
  refreshKey: number;
  refresh: () => void;
  /** Comparing individual people or political parties. Each mode keeps its
   * own selection, so switching back and forth loses nothing. */
  entityType: EntityType;
  setEntityType: (t: EntityType) => void;
  /** Switch mode and select these ids in one step (e.g. "Compare all parties"). */
  compareEntities: (t: EntityType, ids: string[]) => void;
  label: EntityLabel;
  /** Configs of the ACTIVE type only -- what every picker offers. */
  people: PersonConfig[];
  /** Every config, people and parties (for name lookups, Data Sources). */
  allProfiles: PersonConfig[];
  /** True until the people list has loaded at least once. */
  peopleLoading: boolean;
  /** Set when the people list couldn't be fetched (e.g. backend down) --
   * so the UI can say so instead of claiming nobody has been added. */
  peopleError: string | null;
  /** The selected people in comparison order, with real names and colors.
   * Use these instead of hardcoding names/colors anywhere in the UI. */
  selected: SelectedPerson[];
  /** True once at least MIN_PEOPLE people are selected. */
  ready: boolean;
  nameFor: (personId: string) => string;
  colorFor: (personId: string) => string;
  /** Drop an id from both modes' selections (used after deleting it). */
  deselect: (personId: string) => void;
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

const DEFAULT_FILTERS: GlobalFilters = {
  personIds: [],
  platform: "all",
  contentType: "all",
  dateFrom: daysAgoIso(1),
  dateTo: null,
  periodDays: 1,
};

/** The app compares political parties only. People comparison was removed;
 * the entity-type plumbing stays so the label/filters code is unchanged. */
const ENTITY_TYPE: EntityType = "party";

function cleanIds(ids: string[]): string[] {
  return Array.from(new Set(ids.filter(Boolean))).slice(0, MAX_PEOPLE);
}

/** The query params every comparison endpoint shares. */
export function comparisonParams(filters: GlobalFilters): Record<string, unknown> {
  return {
    person_ids: filters.personIds,
    platform: filters.platform,
    content_type: filters.contentType,
    date_from: filters.dateFrom,
    date_to: filters.dateTo,
  };
}

/** A stable useApi dependency list for the shared comparison filters
 * (personIds joined so a new-but-equal array doesn't refetch). */
export function comparisonDeps(filters: GlobalFilters): unknown[] {
  return [filters.personIds.join(","), filters.platform, filters.contentType, filters.dateFrom, filters.dateTo];
}

const FilterContext = createContext<FilterContextValue | null>(null);

export function FilterProvider({ children }: { children: ReactNode }) {
  const [filters, setFiltersState] = useState<GlobalFilters>(DEFAULT_FILTERS);
  const entityType = ENTITY_TYPE;
  const [refreshKey, setRefreshKey] = useState(0);
  // Refetched on refresh() so adding/deleting a person updates the pickers.
  const { data: peopleData, loading: peopleLoading, error: peopleError } =
    useApi(() => api.get<PersonConfig[]>("/profiles"), [refreshKey]);
  const allProfiles = peopleData ?? [];
  const people = useMemo(
    () => allProfiles.filter((p) => (p.entity_type ?? "person") === entityType),
    [allProfiles, entityType]
  );
  const label = ENTITY_LABELS[entityType];

  const selected = useMemo<SelectedPerson[]>(
    () =>
      filters.personIds.map((id, slot) => ({
        id,
        name: allProfiles.find((p) => p.id === id)?.name ?? `${label.One} ${slot + 1}`,
        color: personColor(slot),
      })),
    [filters.personIds, allProfiles, label]
  );

  const value = useMemo<FilterContextValue>(() => {
    const exists = (id: string) => !peopleData || allProfiles.some((p) => p.id === id);
    const switchTo = (t: EntityType, ids?: string[]) => {
      // Only party mode exists; just apply the selection, if any.
      void t;
      if (ids) setFiltersState((prev) => ({ ...prev, personIds: cleanIds(ids.filter(exists)) }));
    };
    return {
      filters,
      setFilters: (patch) =>
        setFiltersState((prev) => {
          const next = { ...prev, ...patch };
          if (patch.personIds !== undefined) {
            // De-dupe, drop blanks, cap at MAX_PEOPLE.
            next.personIds = cleanIds(patch.personIds);
          }
          if (patch.periodDays !== undefined) {
            next.dateFrom = daysAgoIso(patch.periodDays);
            next.dateTo = null;
          }
          return next;
        }),
      refreshKey,
      refresh: () => setRefreshKey((k) => k + 1),
      entityType,
      setEntityType: (t) => switchTo(t),
      compareEntities: (t, ids) => switchTo(t, ids),
      label,
      people,
      allProfiles,
      peopleLoading: peopleLoading && !peopleData,
      peopleError,
      selected,
      ready: selected.length >= MIN_PEOPLE,
      nameFor: (id) => selected.find((p) => p.id === id)?.name ?? allProfiles.find((p) => p.id === id)?.name ?? id,
      colorFor: (id) => selected.find((p) => p.id === id)?.color ?? personColor(0),
      deselect: (id) => {
        setFiltersState((prev) => ({ ...prev, personIds: prev.personIds.filter((x) => x !== id) }));
      },
    };
  }, [filters, refreshKey, entityType, label, people, allProfiles, peopleData, peopleLoading, peopleError, selected]);

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}

export function useFilters(): FilterContextValue {
  const ctx = useContext(FilterContext);
  if (!ctx) throw new Error("useFilters must be used within FilterProvider");
  return ctx;
}
