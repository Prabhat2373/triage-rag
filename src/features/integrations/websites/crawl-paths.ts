export const MAX_CRAWL_PATHS_LENGTH = 4096;

function normalizePath(path: string) {
  const decoded = decodeURIComponent(path);
  return decoded === '/' ? '/' : decoded.replace(/\/+$/, '');
}

export function parseCrawlPaths(value: unknown, preserveWildcard = false): string[] | null {
  if (typeof value !== 'string' || value.length > MAX_CRAWL_PATHS_LENGTH) return null;
  const paths = new Set<string>();

  for (const entry of value.split(/[\n,]/)) {
    const wildcard = entry.trim().endsWith('/*');
    const path = entry.trim().replace(/\/\*$/, '');
    if (!entry.trim()) continue;
    try {
      const normalized = normalizePath(path);
      if (!normalized.startsWith('/') || normalized.startsWith('//') ||
        /[%?#*\\\s\u0000-\u001f]/.test(normalized) ||
        normalized.split('/').some((segment) => segment === '.' || segment === '..')) return null;
      paths.add(preserveWildcard && wildcard ? `${normalized}/*` : normalized);
    } catch {
      return null;
    }
  }

  return [...paths];
}

export function matchesCrawlPath(pathname: string, paths: readonly string[], exact = false) {
  if (!paths.length) return false;
  let path: string;
  try {
    path = normalizePath(pathname);
  } catch {
    path = pathname;
  }
  return paths.some((rule) => {
    const wildcard = rule.endsWith('/*');
    const prefix = wildcard ? rule.slice(0, -2) : rule;
    return path === prefix || ((!exact || wildcard) && path.startsWith(`${prefix}/`));
  });
}
