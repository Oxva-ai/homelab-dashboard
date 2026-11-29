import clsx from 'clsx';

function normalizeId(raw: string): string {
  const s = raw.toLowerCase();
  if (s.includes('jellyfin')) return 'jellyfin';
  if (s.includes('seerr')) return 'seerr';
  if (s.includes('radarr')) return 'radarr';
  if (s.includes('sonarr')) return 'sonarr';
  if (s.includes('prowlarr')) return 'prowlarr';
  if (s.includes('bazarr')) return 'bazarr';
  if (s.includes('qbit')) return 'qbittorrent';
  if (s.includes('adguard')) return 'adguard';
  if (s.includes('kuma')) return 'uptime-kuma';
  if (s.includes('gluetun')) return 'gluetun';
  if (s.includes('glances')) return 'glances';
  if (s.includes('dockge')) return 'dockge';
  if (s.includes('host') || s.includes('server') || s.includes('homelab')) return 'host';
  if (s.includes('tailscale')) return 'tailscale';
  if (s.includes('immich')) return 'immich';
  if (s.includes('syncthing')) return 'syncthing';
  if (s.includes('vaultwarden')) return 'vaultwarden';
  return 'host';
}

const ACCENTS: Record<string, string> = {
  jellyfin: 'bg-purple-500/15 text-purple-300 ring-purple-400/25',
  seerr: 'bg-indigo-500/15 text-indigo-300 ring-indigo-400/25',
  radarr: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  sonarr: 'bg-sky-500/15 text-sky-300 ring-sky-400/25',
  prowlarr: 'bg-orange-500/15 text-orange-300 ring-orange-400/25',
  bazarr: 'bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-400/25',
  qbittorrent: 'bg-blue-500/15 text-blue-300 ring-blue-400/25',
  adguard: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  'uptime-kuma': 'bg-teal-500/15 text-teal-300 ring-teal-400/25',
  gluetun: 'bg-cyan-500/15 text-cyan-300 ring-cyan-400/25',
  glances: 'bg-lime-500/15 text-lime-300 ring-lime-400/25',
  dockge: 'bg-violet-500/15 text-violet-300 ring-violet-400/25',
  host: 'bg-sky-500/15 text-sky-300 ring-sky-400/25',
  tailscale: 'bg-zinc-500/20 text-zinc-200 ring-zinc-400/25',
  immich: 'bg-pink-500/15 text-pink-300 ring-pink-400/25',
  syncthing: 'bg-sky-500/15 text-sky-300 ring-sky-400/25',
  vaultwarden: 'bg-blue-500/15 text-blue-300 ring-blue-400/25',
};

function BrandSvg({ id, className }: { id: string; className?: string }) {
  switch (id) {
    case 'jellyfin':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <path
            d="M12 2.5C9.4 2.5 3.3 14.4 4.6 17.1c1.3 2.7 13.5 2.7 14.8 0C20.7 14.4 14.6 2.5 12 2.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path
            d="M12 8.2c-1.1 0-3.7 5-3.1 6.2.6 1.2 5.6 1.2 6.2 0 .6-1.2-2-6.2-3.1-6.2Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'seerr':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M12 6.5l1.5 3.8 3.9 1.7-3.9 1.7L12 17.5l-1.5-3.8L6.6 12l3.9-1.7L12 6.5Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'radarr':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M9.8 8.5l6.2 3.5-6.2 3.5V8.5Z" fill="currentColor" />
        </svg>
      );
    case 'sonarr':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <rect x="3.5" y="6" width="17" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M8.5 3.5L12 6l3.5-2.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="9.5" cy="12" r="1.4" fill="currentColor" />
          <path d="M13 10.5h4M13 13.5h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'prowlarr':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <circle cx="10.5" cy="10.5" r="5.8" stroke="currentColor" strokeWidth="1.8" />
          <path d="M15 15l5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M8.5 10.5h4M10.5 8.5v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'qbittorrent':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M12 7.5v7.5m0 0l-3-3m3 3l3-3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8 17h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'adguard':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <path
            d="M12 3L4.5 6.2v5.4c0 4.6 3.2 8.7 7.5 9.9 4.3-1.2 7.5-5.3 7.5-9.9V6.2L12 3Z"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path d="M8.8 12.2l2.1 2.2 4.5-4.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'uptime-kuma':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M6.2 12.5h2.6l1.7-3.5 2.4 6 1.8-3.2h3.1"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'gluetun':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <rect x="5" y="10.5" width="14" height="9.5" rx="2.2" stroke="currentColor" strokeWidth="1.75" />
          <path d="M8 10.5V7.8a4 4 0 1 1 8 0v2.7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="12" cy="15.2" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'glances':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <path d="M4 16.5A8 8 0 0 1 20 16.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M12 16l4-5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="16" r="1.6" fill="currentColor" />
        </svg>
      );
    case 'dockge':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <path d="M4 13.5h16c-.5 3.6-3.4 6-8 6s-7.5-2.4-8-6Z" stroke="currentColor" strokeWidth="1.7" />
          <rect x="6.5" y="8" width="3.2" height="3.2" rx="0.5" fill="currentColor" />
          <rect x="10.5" y="8" width="3.2" height="3.2" rx="0.5" fill="currentColor" />
          <rect x="14.5" y="8" width="3.2" height="3.2" rx="0.5" fill="currentColor" />
          <rect x="10.5" y="4" width="3.2" height="3.2" rx="0.5" fill="currentColor" />
        </svg>
      );
    case 'tailscale':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <circle cx="6.5" cy="7" r="1.6" opacity="0.45" />
          <circle cx="12" cy="7" r="1.6" />
          <circle cx="17.5" cy="7" r="1.6" opacity="0.45" />
          <circle cx="6.5" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="17.5" cy="12" r="1.6" />
          <circle cx="6.5" cy="17" r="1.6" opacity="0.45" />
          <circle cx="12" cy="17" r="1.6" />
          <circle cx="17.5" cy="17" r="1.6" opacity="0.45" />
        </svg>
      );
    case 'bazarr':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M7 13h5M14 13h3M7 16h3M12 16h5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'immich':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
          <circle cx="9" cy="10" r="1.6" fill="currentColor" />
          <path d="M5.5 17l4.5-4.5 3.2 3.2 2.3-2.3L18.5 17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'syncthing':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
          <circle cx="7.5" cy="14.5" r="1.4" fill="currentColor" />
          <circle cx="16.8" cy="9.5" r="1.4" fill="currentColor" />
          <circle cx="15.5" cy="16" r="1.4" fill="currentColor" />
          <path d="M12 12l-4.5 2.5M12 12l4.8-2.5M12 12l3.5 4" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'vaultwarden':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <path d="M12 3L4.5 6v6c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" stroke="currentColor" strokeWidth="1.75" />
          <path d="M12 3v18.5" stroke="currentColor" strokeWidth="1.4" opacity="0.55" />
          <path d="M12 3L19.5 6v6c0 4.6-3.2 8.4-7.5 9.5V3Z" fill="currentColor" opacity="0.22" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none">
          <rect x="4" y="4.5" width="16" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.7" />
          <rect x="4" y="13.5" width="16" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="7.5" cy="7.5" r="1" fill="currentColor" />
          <circle cx="7.5" cy="16.5" r="1" fill="currentColor" />
        </svg>
      );
  }
}

export function AppLogo({
  service,
  size = 'md',
}: {
  service: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const key = normalizeId(service);
  const accent = ACCENTS[key] || ACCENTS.host;
  const boxCls =
    size === 'sm'
      ? 'h-6 w-6 rounded-md'
      : size === 'lg'
        ? 'h-9 w-9 rounded-lg'
        : 'h-7 w-7 rounded-md';
  const iconCls = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <div
      className={clsx(
        'flex shrink-0 items-center justify-center ring-1',
        boxCls,
        accent
      )}
    >
      <BrandSvg id={key} className={iconCls} />
    </div>
  );
}
