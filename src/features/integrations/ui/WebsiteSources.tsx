'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { MAX_CRAWL_PATHS_LENGTH } from '../websites/crawl-paths';
import { Globe, LoaderCircle } from 'lucide-react';

type Website = { id: number; name: string; url: string; includedPaths: string[]; excludedPaths: string[]; status: string; pages: number; sections: number; error: string | null };

const button = 'rounded-lg border border-[var(--ui-line)] px-3 py-2 text-sm font-medium disabled:opacity-50';
const input = 'min-w-0 rounded-lg border border-[var(--ui-line)] bg-transparent px-3 py-2 text-sm';

function CrawlPathsField({ kind, value, onChange }: {
  kind: 'included' | 'excluded';
  value: string;
  onChange: (value: string) => void;
}) {
  const included = kind === 'included';
  return (
    <label className="grid gap-1 text-sm font-medium">
      {included ? 'Included paths' : 'Excluded paths'}
      <textarea
        className={input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={included ? '/docs\n/guides/*' : '/overview\n/app/*'}
        maxLength={MAX_CRAWL_PATHS_LENGTH}
        rows={2}
      />
      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
        {included
          ? 'Crawl only the listed pages. Add /* to include subpages. Leave blank to crawl the whole site.'
          : 'Skip these paths and their subpages, even when they are included.'} Enter one path per line.
      </span>
    </label>
  );
}

export function WebsiteSources({ canManage }: { canManage: boolean }) {
  const [sources, setSources] = useState<Website[] | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [includedPaths, setIncludedPaths] = useState('');
  const [excludedPaths, setExcludedPaths] = useState('');
  const [editing, setEditing] = useState<{ id: number; includedPaths: string; excludedPaths: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const active = sources?.some(({ status }) => status === 'queued' || status === 'syncing');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch('/api/integrations/websites', { cache: 'no-store' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!cancelled) {
          setSources(result.sources);
          setLoadError('');
        }
      } catch (failure) {
        if (!cancelled) setLoadError(failure instanceof Error ? failure.message : 'Unable to load websites.');
      }
    }
    void load();
    const timer = active ? window.setInterval(load, 2500) : undefined;
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [active, busy]);

  async function update(body: object) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/integrations/websites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to update the website.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await update({ name, url, includedPaths, excludedPaths })) {
      setName('');
      setUrl('');
      setIncludedPaths('');
      setExcludedPaths('');
    }
  }

  function renderSource(source: Website) {
    const syncing = source.status === 'queued' || source.status === 'syncing';
    return (
      <div key={source.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ui-line)] p-3">
        <div className="min-w-0">
          <p className="font-medium">{source.name}</p>
          <p className="break-all text-xs text-slate-500 dark:text-slate-400">{source.url}</p>
          <p role="status" className="mt-1 flex items-center gap-2 text-xs">
            {syncing && <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />}
            <span className="capitalize">{source.status}</span>
            <span>{source.pages} pages · {source.sections} indexed sections</span>
          </p>
          {source.includedPaths.length > 0 && (
            <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">
              Included paths · {source.includedPaths.join(', ')}
            </p>
          )}
          {source.excludedPaths.length > 0 && (
            <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">
              Excluded paths · {source.excludedPaths.join(', ')}
            </p>
          )}
          {source.status === 'paused' && <p className="mt-1 text-xs text-slate-500">Restarting starts a new crawl.</p>}
          {source.error && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{source.error}</p>}
        </div>
        {canManage && <div className="flex flex-wrap gap-2">
          {!syncing && (
            <button type="button" className={button} disabled={busy} onClick={() => {
              setError('');
              setEditing({ id: source.id, includedPaths: source.includedPaths.join('\n'), excludedPaths: source.excludedPaths.join('\n') });
            }}>Edit crawl paths</button>
          )}
          {syncing ? (
            <button type="button" className={button} disabled={busy} onClick={() => void update({ id: source.id, action: 'pause' })}>Pause sync</button>
          ) : (
            <button type="button" className={button} disabled={busy} onClick={() => void update({ id: source.id })}>
              {source.status === 'paused' ? 'Restart sync' : 'Sync again'}
            </button>
          )}
          <button className={button} disabled={busy} onClick={() => {
            if (window.confirm(`Remove ${source.name} and its indexed content?`)) void update({ id: source.id, action: 'delete' });
          }}>Remove</button>
        </div>}
        {canManage && editing?.id === source.id && (
          <form className="w-full space-y-2 border-t border-[var(--ui-line)] pt-3" onSubmit={async (event) => {
            event.preventDefault();
            if (await update(editing)) setEditing(null);
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <CrawlPathsField kind="included" value={editing.includedPaths} onChange={(includedPaths) => setEditing({ ...editing, includedPaths })} />
              <CrawlPathsField kind="excluded" value={editing.excludedPaths} onChange={(excludedPaths) => setEditing({ ...editing, excludedPaths })} />
            </div>
            <div className="flex gap-2">
              <button className={button} disabled={busy || syncing}>Save and sync</button>
              <button type="button" className={button} disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby="websites" className="space-y-3 rounded-2xl border border-[var(--ui-line)] p-4">
      <h3 id="websites" className="flex items-center gap-2 font-semibold"><Globe className="size-4" />Public websites</h3>
      {canManage && (
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
          <input className={input} aria-label="Source name" placeholder="Source name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
          <input className={input} aria-label="Website or sitemap URL" placeholder="https://docs.example.com/" type="url" value={url} onChange={(e) => setUrl(e.target.value)} required maxLength={2048} />
          <button className={button} disabled={busy || !!loadError}>Add and sync</button>
          <div className="grid gap-3 sm:col-span-full sm:grid-cols-2">
            <CrawlPathsField kind="included" value={includedPaths} onChange={setIncludedPaths} />
            <CrawlPathsField kind="excluded" value={excludedPaths} onChange={setExcludedPaths} />
          </div>
        </form>
      )}
      {(error || loadError) && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error || loadError}</p>}
      {!sources && !loadError && <p role="status" className="text-sm">Loading websites…</p>}
      {sources?.length === 0 && <p className="text-sm text-slate-500">No websites connected.</p>}
      {sources?.map((source) => renderSource(source))}
    </section>
  );
}
