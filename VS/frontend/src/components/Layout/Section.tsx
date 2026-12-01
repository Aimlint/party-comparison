import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ToneContext, type Importance, type Tone } from "./tones";

/** A titled block within a page ("Key numbers", "Trends", ...): an uppercase
 * navy heading, a one-line description and a thin divider, with the cards
 * sitting directly on the page background.
 *
 * `tone` still flows to the cards inside (icon tiles, accents) via
 * ToneContext. `icon` and `importance` are accepted for compatibility with
 * existing pages; the flat heading style doesn't draw them. */
export function Section({
  title, description, action, children, tone = "primary",
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  importance?: Importance;
}) {
  return (
    <ToneContext.Provider value={tone}>
      <section>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-silver pb-3 dark:border-navy-700">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold text-navy dark:text-white">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-dark/55 dark:text-silver/55">{description}</p>}
          </div>
          {action}
        </div>
        {children}
      </section>
    </ToneContext.Provider>
  );
}
