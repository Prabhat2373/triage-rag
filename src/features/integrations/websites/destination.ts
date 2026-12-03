export function publicWebsiteUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
        /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) &&
        /[a-z]/i.test(url.hostname.split('.').at(-1) ?? '')) return url;
  } catch {
    return undefined;
  }
}
