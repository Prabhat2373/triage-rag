import { publicWebsiteUrl } from '@/features/integrations/websites/destination';

export function documentationLink(value: unknown) {
  if (typeof value !== 'string') return undefined;
  try {
    return publicWebsiteUrl(value)?.href;
  } catch {
    return undefined;
  }
}
