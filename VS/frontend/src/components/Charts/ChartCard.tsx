import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTone } from "../Layout/tones";

/** Shared chart panel shell -- a white, softly shadowed card with a bold
 * title, optional subtitle, optional icon badge and header action slot. */
export function ChartCard({
  title,
  subtitle,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
}) {
  const t = useTone();
  return (
    <div className="rounded-xl bg-white p-5 shadow-card transition-shadow duration-150 ease-smooth hover:shadow-card-hover dark:bg-navy-900">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-semibold text-navy dark:text-white">
            {Icon && (
              <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${t.tile}`}>
                <Icon size={15} strokeWidth={2.25} />
              </span>
            )}
            {title}
          </h3>
          {subtitle && <p className="mt-0.5 text-xs text-dark/50 dark:text-silver/50">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}
