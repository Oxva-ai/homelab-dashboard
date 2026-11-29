import {
  Activity, CalendarDays, ChevronDown, Clapperboard, Download, HardDrive, LayoutDashboard,
  Network, PanelLeftClose, PanelLeftOpen, Server, Settings, Shield, Vault,
} from 'lucide-react';
import clsx from 'clsx';
import type { DashboardTab } from '../types';

export const DASHBOARD_PAGES = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Home' },
  { id: 'services', label: 'Services', icon: Server, group: 'Home' },
  { id: 'activity', label: 'Activity', icon: Activity, group: 'Home' },
  { id: 'media', label: 'Media', icon: Clapperboard, group: 'Media' },
  { id: 'downloads', label: 'Downloads', icon: Download, group: 'Media' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'Media' },
  { id: 'storage', label: 'Storage', icon: HardDrive, group: 'System' },
  { id: 'network', label: 'Network', icon: Network, group: 'System' },
  { id: 'backups', label: 'Backups', icon: Vault, group: 'System' },
  { id: 'security', label: 'Security', icon: Shield, group: 'System' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'System' },
] as const;

const GROUPS = ['Home', 'Media', 'System'] as const;

export function Sidebar({ activeTab, onTabChange, collapsed, onToggle }: {
  activeTab: DashboardTab;
  onTabChange: (tab: DashboardTab) => void;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <aside className={clsx(
      'sticky top-14 z-30 shrink-0 border-white/[0.07] bg-[#0a0c10]/90 backdrop-blur-xl transition-all duration-200 md:flex md:h-[calc(100dvh-3.5rem)] md:flex-col md:border-r',
      collapsed ? 'md:w-[4.5rem]' : 'md:w-52',
    )}>
      {/* Mobile select */}
      <div className="border-b border-white/[0.07] px-4 py-2.5 md:hidden">
        <div className="relative">
          <select
            aria-label="Dashboard pages"
            value={activeTab}
            onChange={event => {
              const page = DASHBOARD_PAGES.find(item => item.id === event.currentTarget.value);
              if (page) onTabChange(page.id);
            }}
            className="w-full appearance-none rounded-xl border border-white/10 bg-zinc-900/90 px-3.5 py-2 text-sm text-zinc-100"
          >
            {GROUPS.map(group => (
              <optgroup key={group} label={group}>
                {DASHBOARD_PAGES.filter(p => p.group === group).map(page => (
                  <option key={page.id} value={page.id}>{page.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-2.5 size-4 text-zinc-400" />
        </div>
      </div>

      {/* Desktop grouped navigation */}
      <nav aria-label="Dashboard pages" className="hidden flex-1 flex-col gap-5 overflow-y-auto px-3 py-5 md:flex">
        {GROUPS.map((group, gIdx) => {
          const items = DASHBOARD_PAGES.filter(p => p.group === group);
          return (
            <div key={group} className="space-y-1">
              {!collapsed ? (
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                  {group}
                </div>
              ) : gIdx > 0 ? (
                <div className="mx-2 mb-2 border-t border-white/[0.07]" />
              ) : null}

              {items.map(({ id, label, icon: Icon }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onTabChange(id)}
                    className={clsx(
                      'flex w-full shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition',
                      collapsed && 'justify-center px-0',
                      isActive
                        ? 'bg-sky-500/12 text-sky-200 ring-1 ring-sky-400/20'
                        : 'text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100',
                    )}
                  >
                    <Icon aria-hidden="true" className={clsx('size-4 shrink-0', isActive ? 'text-sky-300' : 'text-zinc-400')} />
                    <span className={collapsed ? 'md:sr-only' : undefined}>{label}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="hidden border-t border-white/[0.06] p-3 md:block">
        <button
          type="button"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={onToggle}
          className={clsx(
            'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.045] hover:text-zinc-100',
            collapsed && 'justify-center px-0',
          )}
        >
          <ToggleIcon aria-hidden="true" className="size-4 shrink-0" />
          {!collapsed && 'Collapse'}
        </button>
      </div>
    </aside>
  );
}
