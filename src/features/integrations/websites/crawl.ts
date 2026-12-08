import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { matchesCrawlPath } from './crawl-paths';
import { publicWebsiteUrl } from './destination';

const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, prefix);

const MAX_PAGES = 1000;
const MAX_BYTES = 2_000_000;
const MAX_SECTIONS = 12_000;

async function fetchPage(url: URL, signal: AbortSignal) {
  signal.throwIfAborted();
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some(({ address }) => blocked.check(address))) {
    throw new Error('The website must resolve to a public IPv4 address.');
  }
  // Pin the validated address while preserving the hostname for HTTP and TLS.
  return new Promise<{ body: string; redirect?: string }>((resolve, reject) => {
    const req = request(url, {
      hostname: addresses[0].address,
      servername: url.hostname,
      rejectUnauthorized: true,
      agent: false,
      signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
      headers: { Host: url.hostname, Accept: 'text/html, application/xml, text/xml, text/plain, application/gzip', 'User-Agent': 'TriageRAG-WebsiteIndexer' },
    }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.destroy();
        resolve({ body: '', redirect: response.headers.location });
        return;
      }
      if (status >= 400) {
        response.destroy();
        reject(new Error(`The website returned HTTP ${status}.`));
        return;
      }
      if (!/html|xml|text\/plain|gzip|octet-stream/i.test(response.headers['content-type'] ?? '')) {
        response.destroy();
        resolve({ body: '' });
        return;
      }
      const chunks: Buffer[] = [];
      let length = 0;
      response.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > MAX_BYTES) response.destroy(new Error('A website page exceeds the 2 MB limit.'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        try {
          const buffer = Buffer.concat(chunks);
          const body = buffer[0] === 0x1f && buffer[1] === 0x8b
            ? gunzipSync(buffer, { maxOutputLength: MAX_BYTES })
            : buffer;
          resolve({ body: body.toString('utf8') });
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(value: string) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (reference, name: string) => {
    if (!name.startsWith('#')) return entities[name] ?? reference;
    const hex = name[1].toLowerCase() === 'x';
    const point = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return point <= 0x10ffff ? String.fromCodePoint(point) : reference;
  });
}

function pageText(html: string) {
  return decode(html.replace(/<[^>]*>/g, ' ')).replace(/[\s\u0000]+/g, ' ').trim();
}

export async function crawlWebsite(
  start: URL,
  signal: AbortSignal,
  progress: (pages: number) => Promise<void>,
  readPage = fetchPage,
  excludedPaths: readonly string[] = [],
  includedPaths: readonly string[] = [],
) {
  const queue: { url: URL; optional: boolean }[] = [];
  const seen = new Set<string>();
  const sections: { url: string; title: string; heading: string; body: string }[] = [];
  let pages = 0;
  let failures = 0;
  const failedPaths = new Set<string>();
  let limited = false;
  const sitemapOnly = /\.xml(?:\.gz)?$/i.test(start.pathname);

  function enqueue(raw: string, from: URL, optional = false) {
    try {
      const url = publicWebsiteUrl(new URL(decode(raw.trim()), from).href);
      if (!url || url.origin !== start.origin || url.search) return;
      if (matchesCrawlPath(url.pathname, excludedPaths)) return;
      if (includedPaths.length && !matchesCrawlPath(url.pathname, includedPaths, true)) return;
      if (url.pathname === '/robots.txt' && !optional) return;
      if (/\.[a-z0-9]+$/i.test(url.pathname) &&
          !/\.(?:html?|xml(?:\.gz)?)$/i.test(url.pathname) && url.pathname !== '/robots.txt') return;
      url.hash = '';
      if (seen.has(url.href)) return;
      if (seen.size >= MAX_PAGES + 2) {
        limited = true;
        return;
      }
      seen.add(url.href);
      queue.push({ url, optional });
    } catch {
      // A malformed link does not prevent crawling the rest of the site.
    }
  }

  if (includedPaths.length) {
    for (const rule of includedPaths) enqueue(rule.replace(/\/\*$/, ''), start);
  } else {
    enqueue(start.href, start);
    if (!sitemapOnly) {
      enqueue('/robots.txt', start, true);
      enqueue('/sitemap.xml', start, true);
    }
  }

  while (queue.length) {
    signal.throwIfAborted();
    const batch = queue.splice(0, 5);
    const results = await Promise.allSettled(batch.map(({ url }) => readPage(url, signal)));
    signal.throwIfAborted();

    const previousPages = pages;
    for (const [index, result] of results.entries()) {
      const { url, optional } = batch[index];
      if (result.status === 'rejected') {
        if (!optional) {
          failures++;
          if (failedPaths.size < 6) failedPaths.add(url.pathname.slice(0, 160));
        }
        continue;
      }
      const { body, redirect } = result.value;
      if (redirect) {
        enqueue(redirect, url, optional);
        continue;
      }
      if (!body) continue;
      if (url.pathname === '/robots.txt') {
        for (const match of body.matchAll(/^\s*sitemap:\s*(\S+)/gim)) enqueue(match[1], url);
        continue;
      }
      if (/<(?:urlset|sitemapindex)\b/i.test(body)) {
        for (const match of body.matchAll(/<loc\b[^>]*>([^<]+)<\/loc>/gi)) enqueue(match[1], url);
        continue;
      }
      if (!/<(?:!doctype\s+html|html|head|body|main|article|a)\b/i.test(body)) continue;

      const links = sitemapOnly && !includedPaths.length ? [] : body.matchAll(/<a\b[^>]*?\s+href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi);
      for (const match of links) {
        enqueue(match[1] ?? match[2] ?? match[3], url);
      }
      const clean = body.replace(/<!--[\s\S]*?-->|<(script|style|nav|aside|footer|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
      const content = clean.match(/<(main|article)\b[^>]*>([\s\S]*?)<\/\1\s*>/i)?.[2]
        ?? clean.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1]
        ?? clean;
      const title = pageText(clean.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') || url.pathname;
      const parts = content.split(/<h[1-6]\b([^>]*)>([\s\S]*?)<\/h[1-6]\s*>/gi);
      const before = sections.length;

      function indexText(html: string, heading: string, anchor?: string) {
        let text = pageText(html);
        while (text && sections.length < MAX_SECTIONS) {
          const space = text.lastIndexOf(' ', 2200);
          const end = text.length <= 2200 ? text.length : space >= 1600 ? space : 2200;
          sections.push({
            url: anchor ? `${url.href}#${encodeURIComponent(anchor)}` : url.href,
            title: title.slice(0, 300), heading: heading.slice(0, 300), body: text.slice(0, end),
          });
          text = text.slice(end).trimStart();
        }
        if (text) limited = true;
      }

      indexText(parts[0], title);
      for (let index = 1; index < parts.length; index += 3) {
        const [, doubleQuoted, singleQuoted, bare] =
          parts[index].match(/(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) ?? [];
        const heading = pageText(parts[index + 1]);
        indexText(parts[index + 2], heading, doubleQuoted ?? singleQuoted ?? bare);
      }
      if (sections.length > before) pages++;
    }
    if (pages !== previousPages) await progress(pages);
  }
  return { pages, sections, failures, failedPaths: [...failedPaths], limited };
}
