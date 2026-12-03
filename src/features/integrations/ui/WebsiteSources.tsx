'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Globe, LoaderCircle } from 'lucide-react';

type Website = { id: number; name: string; url: string; status: string; pages: number; sections: number; error: string | null };

const button = 'rounded-lg border border-[var(--ui-line)] px-3 py-2 text-sm font-medium disabled:opacity-50';
const input = 'min-w-0 rounded-lg border border-[var(--ui-line)] bg-transparent px-3 py-2 text-sm';

export function WebsiteSources({ canManage }: { canManage: boolean }) {
  const [sources, setSources] = useState<Website[] | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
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
    if (await update({ name, url })) {
      setName('');
      setUrl('');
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
          {source.status === 'paused' && <p className="mt-1 text-xs text-slate-500">Restarting starts a new crawl.</p>}
          {source.error && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{source.error}</p>}
        </div>
        {canManage && <div className="flex gap-2">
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
        </form>
      )}
      {(error || loadError) && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error || loadError}</p>}
      {!sources && !loadError && <p role="status" className="text-sm">Loading websites…</p>}
      {sources?.length === 0 && <p className="text-sm text-slate-500">No websites connected.</p>}
      {sources?.map((source) => renderSource(source))}
    </section>
  );
}
