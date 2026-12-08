import assert from 'node:assert/strict';
import test from 'node:test';
import { crawlWebsite } from '../src/features/integrations/websites/crawl';

test('discovers sibling pages and nested sitemaps and indexes full page content', async () => {
  const longText = 'x'.repeat(2300) + ' End of the guide.';
  const pages = new Map([
    ['/docs/start', '<html><main>Start here <a href=/guide>Guide</a><a href="https://other.example/skip">Skip</a></main></html>'],
    ['/robots.txt', 'Sitemap: https://docs.example/maps/index.xml'],
    ['/maps/index.xml', '<sitemapindex><sitemap><loc>https://docs.example/maps/extra.xml.gz</loc></sitemap></sitemapindex>'],
    ['/maps/extra.xml.gz', '<urlset><url><loc>https://docs.example/unlinked</loc></url></urlset>'],
    ['/guide', `<html><main><h2 id="setup">Setup</h2><p>${longText}</p></main></html>`],
    ['/unlinked', '<html><main>Found only in the sitemap</main></html>'],
  ]);
  const fetched: string[] = [];
  const result = await crawlWebsite(new URL('https://docs.example/docs/start'), new AbortController().signal,
    async () => {}, async (url) => {
      fetched.push(url.href);
      const body = pages.get(url.pathname);
      if (!body) throw new Error('Not found');
      return { body };
    });

  assert.equal(result.pages, 3);
  assert.equal(result.failures, 0);
  assert.equal(result.limited, false);
  assert.ok(fetched.every((url) => url.startsWith('https://docs.example/')));
  const guide = result.sections.filter(({ url }) => url === 'https://docs.example/guide#setup');
  assert.equal(guide.map(({ body }) => body).join(''), longText);
  assert.ok(result.sections.some(({ body }) => body === 'Found only in the sitemap'));
});

test('skips excluded branches from links, sitemaps, and redirects before applying the crawl limit', async () => {
  const visited: string[] = [];
  const pages = new Map([
    ['/', '<html><main><a href="/app">App</a><a href="/app-guide">Guide</a><a href="/redirect">Redirect</a></main></html>'],
    ['/robots.txt', 'Sitemap: https://docs.example/sitemap.xml'],
    ['/sitemap.xml', '<urlset>' + Array.from({ length: 1100 }, (_, i) =>
      `<url><loc>https://docs.example/overview/${i}</loc></url>`).join('') + '</urlset>'],
    ['/app-guide', '<html><main>Public guide</main></html>'],
  ]);
  const result = await crawlWebsite(new URL('https://docs.example/'), new AbortController().signal,
    async () => {}, async (url) => {
      visited.push(url.pathname);
      if (url.pathname === '/redirect') return { body: '', redirect: '/%61pp/private' };
      return { body: pages.get(url.pathname) ?? '' };
    }, ['/app', '/overview']);
  assert.deepEqual(visited.sort(), ['/', '/app-guide', '/redirect', '/robots.txt', '/sitemap.xml']);
  assert.equal(result.limited, false);
  assert.ok(result.sections.some(({ body }) => body === 'Public guide'));
});

test('fetches only exact included pages or explicitly included branches', async () => {
  const visited: string[] = [];
  const pages = new Map([
    ['/docs', '<html><main><a href="/docs/topic">Topic</a><a href="/outside.xml">Outside</a></main></html>'],
    ['/guides', '<html><main><a href="/guides/setup">Setup</a><a href="/guides/private">Private</a></main></html>'],
    ['/guides/setup', '<html><main>Setup guide</main></html>'],
  ]);
  const result = await crawlWebsite(new URL('https://docs.example/'), new AbortController().signal,
    async () => {}, async (url) => {
      visited.push(url.pathname);
      return { body: pages.get(url.pathname) ?? '' };
    }, ['/guides/private'], ['/docs', '/guides/*']);

  assert.deepEqual(visited.sort(), ['/docs', '/guides', '/guides/setup']);
  assert.equal(result.pages, 3);
});
