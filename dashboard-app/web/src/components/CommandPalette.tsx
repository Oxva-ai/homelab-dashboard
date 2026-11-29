import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Film, GitCompare, RefreshCw, Search, X } from 'lucide-react';
import type { DashboardTab, RecentMediaItem, ServiceCardData } from '../types';
import { AppLogo } from './AppLogo';
import { StatusBadge } from './StatusBadge';
import { DASHBOARD_PAGES } from './Sidebar';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  shortcuts: ServiceCardData[];
  recentMedia: RecentMediaItem[];
  onTabChange: (tab: DashboardTab) => void;
  onSyncLibrary: () => void;
  onReconcile: () => void;
}

export function CommandPalette({
  open,
  onClose,
  shortcuts,
  recentMedia,
  onTabChange,
  onSyncLibrary,
  onReconcile,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open) {
      if (dialog.current && !dialog.current.open) dialog.current.showModal();
    } else {
      dialog.current?.close();
      setQuery('');
    }
  }, [open]);

  const q = query.trim().toLowerCase();
  const filteredServices = shortcuts.filter(
    (s) => s.href && `${s.name} ${s.description}`.toLowerCase().includes(q)
  );
  const filteredMedia = recentMedia.filter((m) =>
    `${m.title} ${m.year || ''} ${m.videoCodec || ''}`.toLowerCase().includes(q)
  );
  const filteredPages = DASHBOARD_PAGES.filter(page => page.label.toLowerCase().includes(q));
  const actions = [
    { name: 'Sync Jellyfin Library & Seerr', icon: RefreshCw, run: onSyncLibrary },
    { name: 'Reconcile Radarr, Sonarr & Jellyfin Library', icon: GitCompare, run: onReconcile },
  ].filter(action => action.name.toLowerCase().includes(q));

  return (
    <dialog
      ref={dialog}
      aria-label="Global search"
      onCancel={onClose}
      className="fixed inset-0 mx-auto mt-16 w-[calc(100%-2rem)] max-w-lg bg-transparent text-zinc-100 backdrop:bg-black/75 backdrop:backdrop-blur-sm"
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/15 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            autoFocus
            type="search"
            aria-label="Search pages, services, or recent media"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to service, movie, view, or action..."
            className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <button type="button" aria-label="Close search" onClick={onClose} className="text-zinc-500 hover:text-zinc-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-2 text-xs">
          {filteredPages.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                onTabChange(id);
                onClose();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-zinc-200 hover:bg-white/[0.06]"
            >
              <Icon className="size-3.5 text-sky-300" />
              {label}
            </button>
          ))}

          {actions.map(({ name, icon: Icon, run }) => (
            <button
              key={name}
              type="button"
              onClick={() => {
                onClose();
                run();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06]"
            >
              <Icon className="size-3.5 text-indigo-300" />
              {name}
            </button>
          ))}

          {filteredPages.length + actions.length + filteredServices.length + filteredMedia.length === 0 && (
            <p className="px-2.5 py-3 text-zinc-400">No results match your search.</p>
          )}
          {filteredServices.length > 0 && (
            <>
              <div className="mt-2 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Services
              </div>
              {filteredServices.map((s) => (
                <a
                  key={s.id}
                  href={s.href!}
                  target="_blank"
                  rel="noreferrer"
                  onClick={onClose}
                  className="flex items-center justify-between rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-white/[0.06]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <AppLogo service={s.id} size="sm" />
                    <span className="font-medium">{s.name}</span>
                    <StatusBadge status={s.status} dotOnly />
                    <span className="truncate text-zinc-500">{s.kpiValue}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                </a>
              ))}
            </>
          )}

          {filteredMedia.length > 0 && (
            <>
              <div className="mt-2 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Recent Media
              </div>
              {filteredMedia.slice(0, 6).map((m) => (
                <a
                  key={m.id}
                  href={m.watchUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={onClose}
                  className="flex items-center justify-between rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-white/[0.06]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Film className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    <span className="truncate">
                      {m.title} {m.year ? `(${m.year})` : ''}
                    </span>
                    {m.resolution && (
                      <span className="mono-num rounded bg-zinc-800 px-1 py-0 text-[10px] text-sky-300">
                        {m.resolution}
                      </span>
                    )}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                </a>
              ))}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
