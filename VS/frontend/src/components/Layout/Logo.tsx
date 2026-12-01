/** The app's logo mark: two side-by-side bars of different heights on a
 * white tile -- "comparing two parties". Plain static SVG (no icon font, no
 * animation) so it renders crisply at any size. The same drawing is used as
 * the favicon in index.html; keep the two in sync. */
export function LogoMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label="Party Comparison logo"
      className={`shrink-0 ${className}`}
    >
      <rect width="40" height="40" rx="10" fill="#FFFFFF" />
      {/* baseline */}
      <rect x="8" y="29.5" width="24" height="2.5" rx="1.25" fill="#7B4DFF" opacity="0.3" />
      {/* party A -- purple, taller */}
      <rect x="10" y="9" width="8.5" height="18.5" rx="2.5" fill="#7B4DFF" />
      {/* party B -- yellow, shorter */}
      <rect x="21.5" y="15" width="8.5" height="12.5" rx="2.5" fill="#FFD23F" />
    </svg>
  );
}

/** Mark + wordmark, white on the purple sidebar. */
export function Logo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <LogoMark size={collapsed ? 36 : 40} className="rounded-[10px] shadow-primary" />
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[17px] font-bold text-white">Party Comparison</div>
          <div className="truncate text-xs text-white/65">Social media comparison</div>
        </div>
      )}
    </div>
  );
}
