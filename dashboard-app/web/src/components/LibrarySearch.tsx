import { useState } from 'react';
import { Search } from 'lucide-react';
import clsx from 'clsx';
import type { LibrarySearchResponse } from '../types';
import { formatBytes } from '../utils/format';

export function LibrarySearch() {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<'' | 'Movie' | 'Episode'>('');
  const [search, setSearch] = useState({ query: '', type: '' });
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<LibrarySearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function load(filters: typeof search, nextPage: number) {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ q: filters.query, page: String(nextPage) });
      if (filters.type) params.set('type', filters.type);
      const response = await fetch(`/api/media/library?${params}`, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Library search unavailable');
      const data: LibrarySearchResponse = await response.json();
      setSearch(filters);
      setPage(nextPage);
      setResult(data);
    } catch {
      setError('The Jellyfin library could not be loaded. Try again when Jellyfin is available.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel rounded-2xl p-4" aria-labelledby="library-search-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="library-search-title" className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
          Library Search
        </h2>
        <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-0.5">
          {(
            [
              { id: '', label: 'All' },
              { id: 'Movie', label: 'Movies' },
              { id: 'Episode', label: 'Episodes' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.label}
              type="button"
              onClick={() => {
                setType(tab.id);
                if (result && !loading) void load({ query: query.trim(), type: tab.id }, 1);
              }}
              className={clsx(
                'rounded-lg px-2.5 py-1 text-[11px] font-medium transition',
                type === tab.id
                  ? 'bg-sky-500/18 text-sky-200 ring-1 ring-sky-400/25'
                  : 'text-zinc-400 hover:text-zinc-100'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <form
        className="flex flex-wrap gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!loading) void load({ query: query.trim(), type }, 1);
        }}
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 pl-10 pr-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400/40 focus:outline-none"
            type="search"
            value={query}
            maxLength={120}
            aria-label="Title, year, codec, resolution or subtitle language"
            placeholder="Search Jellyfin by title, codec, resolution, or subtitle language…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <button
          className="rounded-xl border border-sky-400/25 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
          disabled={loading}
        >
          {loading ? 'Searching…' : 'Search'}
        </button>
      </form>

      {(loading || error || result) && (
        <div aria-live="polite" className="mt-3 text-xs text-zinc-400">
          {loading ? 'Searching Jellyfin…' : error || (result ? `${result.total} matching items` : '')}
        </div>
      )}

      {result && result.items.length > 0 && (
        <div className="mt-2 divide-y divide-white/[0.06]">
          {result.items.map((item) => (
            <article key={item.id} className="py-3">
              <a
                className="break-words text-sm font-medium text-sky-300 hover:underline"
                href={item.watchUrl}
                target="_blank"
                rel="noreferrer"
              >
                {item.series ? `${item.series} · ` : ''}
                {item.title}
                {item.year ? ` (${item.year})` : ''}
              </a>
              <p className="mono-num mt-1 break-words text-xs text-zinc-400">
                {[
                  item.type === 'Episode' && item.season != null && item.episode != null
                    ? `S${item.season}E${item.episode}`
                    : null,
                  item.resolution,
                  item.videoCodec,
                  item.bitDepth ? `${item.bitDepth}-bit` : null,
                  item.hdr,
                  item.audioCodec,
                  item.sizeBytes ? formatBytes(item.sizeBytes) : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Media stream metadata unavailable'}
              </p>
              <p className="mt-1 break-words text-xs text-zinc-500">
                {item.subtitles == null
                  ? 'Subtitle metadata unavailable'
                  : item.subtitles.length === 0
                    ? 'No subtitle tracks recorded'
                    : `Subtitles: ${item.subtitles
                        .map(
                          (track) =>
                            [track.language, track.codec, track.external ? 'external' : null]
                              .filter(Boolean)
                              .join(' ') || 'unspecified'
                        )
                        .join(', ')}`}
              </p>
            </article>
          ))}
        </div>
      )}

      {result && result.total > 25 && (
        <nav className="mt-3 flex items-center gap-3" aria-label="Library search result pages">
          <button
            className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/20 disabled:opacity-40"
            disabled={loading || page <= 1}
            onClick={() => void load(search, page - 1)}
          >
            Previous
          </button>
          <span className="mono-num text-xs text-zinc-400">
            Page {page} of {Math.ceil(result.total / 25)}
          </span>
          <button
            className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/20 disabled:opacity-40"
            disabled={loading || page * 25 >= result.total}
            onClick={() => void load(search, page + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
