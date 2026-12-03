import { documentationLink } from '../stackconsole-url';
import type { ChatMessage, SourceItem } from '../types';

export function visibleEvidence(message?: ChatMessage): SourceItem[] {
  const sources = message?.sources ?? [];
  if (!sources.some(({ documentationUrl }) => documentationUrl)) return sources;

  const byCode = new Map(sources.map((source) => [source.ticketCode, source]));
  const pages = new Map<string, SourceItem>();
  for (const [citation] of (message?.content ?? '').matchAll(/\[\s*DOC-\d+(?:\s*,\s*DOC-\d+)*\s*\]/g)) {
    for (const [code] of citation.matchAll(/DOC-\d+/g)) {
      const source = byCode.get(code);
      const url = documentationLink(source?.documentationUrl);
      if (!source || !url) continue;
      const page = new URL(url);
      page.hash = '';
      if (!pages.has(page.href)) pages.set(page.href, source);
    }
  }
  return [...pages.values()];
}
