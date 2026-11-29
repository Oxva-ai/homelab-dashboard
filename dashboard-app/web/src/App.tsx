import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DashboardTab,
  LivePollResponse,
  MediaCatalogResponse,
  OverviewResponse,
  SummaryPollResponse,
  SystemHistoryResponse,
  TimeRange,
} from './types';
import { AlertsBanner } from './components/AlertsBanner';
import { CommandPalette } from './components/CommandPalette';
import { MediaView } from './components/MediaView';
import { DASHBOARD_PAGES, Sidebar } from './components/Sidebar';
import { ActivityView, BackupsView, CalendarView, DownloadsView, NetworkView, OVERVIEW_WIDGETS, SettingsView } from './components/OperationsViews';
import type { WidgetId } from './components/OperationsViews';
import { OverviewView } from './components/OverviewView';
import { ServicesView } from './components/ServicesView';
import { SystemView } from './components/SystemView';
import { TopBar } from './components/TopBar';

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res.json();
}

const preferencesKey = 'homelab-dashboard-preferences';
const ranges = ['1h', '24h', '7d', '30d', '90d'];

function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(preferencesKey) || '{}');
    return {
      collapsed: saved.collapsed === true,
      range: (ranges.includes(saved.range) ? saved.range : '1h') as TimeRange,
      hidden: OVERVIEW_WIDGETS.map(widget => widget.id)
        .filter(id => Array.isArray(saved.hidden) && saved.hidden.includes(id)),
    };
  } catch {
    return { collapsed: false, range: '1h' as const, hidden: [] as WidgetId[] };
  }
}

type AdminAction = (token: string) => Promise<void>;

export function App() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [catalog, setCatalog] = useState<MediaCatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [mediaView, setMediaView] = useState<'library' | 'pipeline'>('library');
  const [initialPreferences] = useState(loadPreferences);
  const [range, setRange] = useState<TimeRange>(initialPreferences.range);
  const [collapsed, setCollapsed] = useState(initialPreferences.collapsed);
  const [hidden, setHidden] = useState(initialPreferences.hidden);
  const [pendingAction, setPendingAction] = useState<AdminAction | null>(null);
  const adminDialog = useRef<HTMLDialogElement>(null);
  const adminToken = useRef('');
  const needsCatalog = activeTab === 'media' || activeTab === 'calendar';
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(preferencesKey, JSON.stringify({ range, collapsed, hidden }));
    } catch {
      // Preferences remain usable during the current session.
    }
  }, [range, collapsed, hidden]);

  useEffect(() => {
    if (pendingAction && adminDialog.current && !adminDialog.current.open) {
      adminDialog.current.showModal();
    }
  }, [pendingAction]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3800);
  }, []);

  const loadOverview = useCallback(async (selectedRange: TimeRange = range) => {
    try {
      const ov = await getJson<OverviewResponse>(`/api/overview?range=${selectedRange}`);
      setData(ov);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard telemetry');
    }
  }, [range]);

  const loadCatalog = useCallback(async () => {
    try {
      const cat = await getJson<MediaCatalogResponse>('/api/media/catalog');
      setCatalog(cat);
    } catch {
      // keep existing catalog snapshot on transient error
    }
  }, []);

  useEffect(() => {
    loadOverview(initialPreferences.range);
  }, []);

  useEffect(() => {
    if (needsCatalog && !catalog) {
      loadCatalog();
    }
  }, [needsCatalog, catalog, loadCatalog]);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (adminDialog.current?.open) return;
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  // Consolidated visibility-aware polling
  useEffect(() => {
    const liveTimer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const live = await getJson<LivePollResponse>(`/api/live?range=${range}`);
        setData((prev) =>
          prev
            ? {
                ...prev,
                generatedAt: live.generatedAt,
                system: live.system,
                playback: live.playback,
                downloads: live.downloads,
              }
            : prev
        );
      } catch {
        // transient poll error ignored
      }
    }, 5000);

    const summaryTimer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const sum = await getJson<SummaryPollResponse>('/api/summary');
        setData((prev) =>
          prev
            ? {
                ...prev,
                pipeline: sum.pipeline,
                libraryStats: sum.libraryStats,
                activity: sum.activity,
                services: sum.services,
                alerts: sum.alerts,
              }
            : prev
        );
      } catch {
        // transient poll error ignored
      }
    }, 20000);

    const catalogTimer = setInterval(async () => {
      if (document.hidden) return;
      if (needsCatalog) {
        loadCatalog();
      } else {
        try {
          const mediaRecent = await getJson<OverviewResponse['mediaRecent']>('/api/media/recent');
          setData((prev) => (prev ? { ...prev, mediaRecent } : prev));
        } catch {
          // ignore
        }
      }
    }, 60000);

    const onVisChange = () => {
      if (!document.hidden) {
        loadOverview(range);
        if (needsCatalog) loadCatalog();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      clearInterval(liveTimer);
      clearInterval(summaryTimer);
      clearInterval(catalogTimer);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [needsCatalog, loadCatalog, loadOverview, range]);

  const handleRangeChange = async (newRange: TimeRange) => {
    setRange(newRange);
    setLoadingHistory(true);
    try {
      const res = await getJson<SystemHistoryResponse>(`/api/system/history?range=${newRange}`);
      setData((prev) =>
        prev
          ? {
              ...prev,
              system: {
                ...prev.system,
                history: res.history,
                historyMeta: res.historyMeta,
              },
            }
          : prev
      );
    } catch {
      showToast('Failed to load historical telemetry');
    } finally {
      setLoadingHistory(false);
    }
  };

  const navigate = (tab: DashboardTab) => {
    if (tab === activeTab) return;
    if (tab === 'media') setMediaView('library');
    setActiveTab(tab);
    window.scrollTo({ top: 0 });
  };

  const runAdminAction = async (action: AdminAction) => {
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    if (location.protocol !== 'https:' && !loopback) {
      showToast('Open the private SSH dashboard to run administrative actions.');
      return;
    }
    try {
      const status = await getJson<{ sshAuthorized: boolean; tokenConfigured: boolean }>('/api/admin/status');
      if (status.sshAuthorized) {
        void action('');
        return;
      }
      if (!status.tokenConfigured) {
        showToast('Open the private SSH dashboard to run administrative actions.');
        return;
      }
    } catch {
      showToast('Could not verify dashboard administrator access.');
      return;
    }
    if (adminToken.current) void action(adminToken.current);
    else setPendingAction(() => action);
  };

  const actionError = async (res: Response, fallback: string) => {
    if (res.status === 401) adminToken.current = '';
    const body = await res.json().catch(() => ({}));
    showToast(body.error || fallback);
  };

  const handleSyncLibrary = () => runAdminAction(async token => {
    setSyncing(true);
    try {
      const res = await fetch('/api/actions/refresh-library', {
        method: 'POST',
        headers: { 'X-Dashboard-Action': '1', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) {
        await actionError(res, `Sync failed (HTTP ${res.status})`);
        return;
      }
      showToast('Jellyfin library scan & Seerr sync triggered');
      setTimeout(() => {
        loadOverview(range);
        if (needsCatalog) loadCatalog();
      }, 1500);
    } catch {
      showToast('Failed to trigger Jellyfin scan');
    } finally {
      setSyncing(false);
    }
  });

  const handleReconcile = () => runAdminAction(async token => {
    setReconciling(true);
    try {
      const res = await fetch('/api/actions/reconcile', {
        method: 'POST',
        headers: { 'X-Dashboard-Action': '1', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) {
        await actionError(res, `Reconcile failed (HTTP ${res.status})`);
        return;
      }
      const body = await res.json();
      showToast(
        body.triggered > 0
          ? `Reconciled: queued ${body.triggered} missing sync job(s)`
          : `Reconciled: 0 drift detected`
      );
      loadOverview(range);
      loadCatalog();
    } catch {
      showToast('Failed to run library reconciliation');
    } finally {
      setReconciling(false);
    }
  });

  if (!data) {
    return (
      <div className="ambient-bg flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <div className="panel max-w-sm rounded-2xl p-6">
          <div className="mb-2 text-sm font-semibold text-zinc-100">
            {error ? 'Connection Issue' : 'Loading Homelab Dashboard...'}
          </div>
          <div className="text-xs text-zinc-400">
            {error || 'Aggregating telemetry, media pipeline, and service health.'}
          </div>
          {error && <button type="button" onClick={() => loadOverview(range)} className="mt-4 rounded-md border border-white/10 px-3 py-1.5 text-sm text-zinc-200 hover:bg-white/5">Retry</button>}
        </div>
      </div>
    );
  }

  const hasCritical = data.alerts.some((a) => a.severity === 'critical');
  const vpnLoc = data.services.vpn.city
    ? [data.services.vpn.country, data.services.vpn.city].filter(Boolean).join(' · ')
    : data.services.vpn.country || 'VPN Connected';

  return (
    <div className="ambient-bg min-h-screen pb-8">
      <TopBar
        onTabChange={navigate}
        alertCount={data.alerts.length}
        hasCriticalAlert={hasCritical}
        telemetryAvailable={data.system.telemetryStatus.available}
        telemetryStaleSec={data.system.telemetryStatus.staleSec}
        vpnConnected={data.services.vpn.connected}
        vpnLocation={vpnLoc}
        syncing={syncing}
        onSyncLibrary={handleSyncLibrary}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      {toast && (
        <div role="status" className="fixed right-4 top-16 z-50 rounded-lg border border-sky-500/30 bg-zinc-950/95 px-3.5 py-2 text-xs font-medium text-sky-200 shadow-lg backdrop-blur">
          {toast}
        </div>
      )}

      <div className="md:flex">
        <Sidebar activeTab={activeTab} onTabChange={navigate} collapsed={collapsed} onToggle={() => setCollapsed(value => !value)} />
        <main className="mx-auto w-full min-w-0 max-w-[1540px] space-y-6 px-4 py-6 sm:px-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
                {DASHBOARD_PAGES.find(page => page.id === activeTab)?.label}
              </h1>
              {activeTab === 'overview' && (
                <p className="mt-0.5 text-xs text-zinc-400">
                  {data.services.containers.filter((c) => c.state === 'running').length}/{data.services.containers.length} containers running
                  {data.system.uptime ? ` · Up ${data.system.uptime}` : ''}
                  {data.services.uptimeKuma.available ? ` · ${data.services.uptimeKuma.up}/${data.services.uptimeKuma.total} monitors UP` : ''}
                </p>
              )}
            </div>
          </div>
          {activeTab === 'overview' && <AlertsBanner alerts={data.alerts} />}

        {activeTab === 'overview' && (
          <OverviewView
            data={data}
            onTabChange={navigate}
            onOpenPipeline={() => {
              navigate('media');
              setMediaView('pipeline');
            }}
            hidden={hidden}
          />
        )}

        {activeTab === 'media' && (
          <MediaView
            view={mediaView}
            onViewChange={setMediaView}
            playback={data.playback}
            downloads={data.downloads}
            pipeline={data.pipeline}
            libraryStats={data.libraryStats}
            catalog={catalog}
            shortcuts={data.services.shortcuts}
            syncing={syncing}
            reconciling={reconciling}
            onSyncLibrary={handleSyncLibrary}
            onReconcile={handleReconcile}
          />
        )}

        {activeTab === 'storage' && (
          <SystemView
            system={data.system}
            services={data.services}
            range={range}
            onRangeChange={handleRangeChange}
            loadingHistory={loadingHistory}
          />
        )}

          {activeTab === 'downloads' && <DownloadsView downloads={data.downloads} shortcuts={data.services.shortcuts} />}
          {activeTab === 'calendar' && <CalendarView catalog={catalog} />}
          {activeTab === 'activity' && <ActivityView data={data} />}
          {activeTab === 'services' && <ServicesView services={data.services} />}
          {activeTab === 'network' && <NetworkView data={data} />}
          {activeTab === 'backups' && <BackupsView backups={data.system.backups} />}
          {activeTab === 'security' && <ServicesView services={data.services} securityOnly />}
          {activeTab === 'settings' && (
            <SettingsView hidden={hidden} range={range} onRangeChange={handleRangeChange}
              shortcuts={data.services.shortcuts}
              onToggleWidget={id => setHidden(values => values.includes(id)
                ? values.filter(value => value !== id)
                : [...values, id])}
            />
          )}
        </main>
      </div>

      <dialog
        ref={adminDialog}
        aria-labelledby="admin-action-title"
        onClose={() => setPendingAction(null)}
        className="m-auto w-[min(90vw,26rem)] rounded-xl border border-white/15 bg-zinc-950 p-5 text-zinc-100 backdrop:bg-black/70"
      >
        {pendingAction && <form onSubmit={event => {
          event.preventDefault();
          const token = String(new FormData(event.currentTarget).get('token') ?? '').trim();
          if (!token) return;
          adminToken.current = token;
          adminDialog.current?.close();
          void pendingAction(token);
        }}>
          <h2 id="admin-action-title" className="mb-4 text-base font-semibold">Authorize dashboard action</h2>
          <label className="block text-sm text-zinc-300">
            Administrator token
            <input autoFocus required autoComplete="off" name="token" type="password" className="mt-1 block w-full rounded-lg border border-white/15 bg-zinc-900 px-3 py-2 text-zinc-100" />
          </label>
          <div className="mt-4 flex justify-end gap-3 text-sm">
            <button type="button" onClick={() => adminDialog.current?.close()}>Cancel</button>
            <button type="submit" className="rounded-md bg-sky-200 px-3 py-1.5 font-semibold text-zinc-950">Authorize</button>
          </div>
        </form>}
      </dialog>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        shortcuts={data.services.shortcuts}
        recentMedia={data.mediaRecent}
        onTabChange={navigate}
        onSyncLibrary={handleSyncLibrary}
        onReconcile={handleReconcile}
      />
    </div>
  );
}

export default App;
