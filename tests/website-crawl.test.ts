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
