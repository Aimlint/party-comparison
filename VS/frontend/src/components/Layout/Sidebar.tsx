import { useState } from "react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useApi } from "../../hooks/useApi";
import { api } from "../../services/api";
import { Logo } from "./Logo";
import { NAV_GROUPS } from "./navigation";

const COLLAPSE_KEY = "sidebar-collapsed";

/** Left navigation: navy gradient panel (#16305A -> #0B1A31), yellow block for the current page. Can be
 * collapsed to icons only (remembered across reloads). */
export function Sidebar() {
  const { data: health } = useApi(() => api.get<any>("/health"), []);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1");
  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });
  };

  return (
    <aside
      className={`flex h-screen shrink-0 flex-col bg-gradient-to-b from-[#16305A] to-[#0B1A31] text-white transition-[width] duration-200 dark:from-navy-900 dark:to-navy-950 ${
        collapsed ? "w-[72px]" : "w-64"
      }`}
    >
      <div className={`flex items-center py-5 ${collapsed ? "justify-center px-2" : "px-5"}`}>
        <Logo collapsed={collapsed} />
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-3">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="mt-4 first:mt-1">
            {collapsed ? (
              <div className="mx-2 mb-2 h-px bg-white/20" />
            ) : (
              <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/60">{group.title}</div>
            )}
            <div className="space-y-1">
              {group.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  title={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg py-2.5 text-[15px] transition-all duration-150 ease-smooth ${
                      collapsed ? "justify-center px-0" : "px-3"
                    } ${
                      isActive
                        ? "nav-active font-semibold"
                        : "text-white/85 hover:bg-white/15 hover:text-white"
                    }`
                  }
                >
                  <Icon size={18} strokeWidth={2} className="shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/20 px-3 py-3">
        {!collapsed && (
          <div className="mb-2 px-2 text-xs text-white/70">
            <div className="flex items-center gap-1.5 py-0.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Running locally
            </div>
            {health?.demo_mode && (
              <div className="mt-1.5 inline-flex items-center rounded-full bg-gold px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-navy">
                Demo Mode
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={toggle}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`flex w-full items-center gap-2 rounded-lg py-1.5 text-xs text-white/60 hover:bg-white/10 hover:text-white ${
            collapsed ? "justify-center" : "px-2"
          }`}
        >
          {collapsed ? <ChevronsRight size={15} /> : <><ChevronsLeft size={15} /> Collapse</>}
        </button>
      </div>
    </aside>
  );
}
