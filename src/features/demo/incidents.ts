import type { IncidentRecord } from '@/features/incidents/incident-records';
import { sampleIncidentGroups } from './sample-incidents';

const featured = [
  {
    title: 'Invoice exports timed out',
    category: 'Billing',
    symptom: 'Account 2001. At 09:15 UTC, a finance analyst tried to export 18,400 invoices for quarter-end reconciliation. After 60 seconds, the console displayed “504 Gateway Timeout.” A one-day export still downloaded, and retrying the quarter showed the same error.',
    resolution: 'Billing Engineering traced the request to the gateway timeout while the app was still generating the file. They moved large exports to a background job and exposed its progress in the billing page. The analyst downloaded the completed file and reconciled all 18,400 rows against the invoice register.',
    aliases: 'invoice export invoice not loading gateway timeout 504 2001',
  },
  {
    title: 'VM creation returned HTTP 500',
    category: 'Infrastructure',
    symptom: 'Account 1001. The customer selected a 4-vCPU Linux VM in az-1. Clicking Create returned HTTP 500 with “Resources are exhausted in this account. Please contact your administrator.” Existing VMs were healthy, and a retry with a smaller image returned the same message.',
    resolution: 'Cloud Operations checked the quota ledger and found all 16 account vCPUs allocated across four running VMs. After the account owner approved a quota increase to 24 vCPUs, the customer retried in az-1. The VM reached Running, the customer signed in, and the ledger showed 20 of 24 vCPUs allocated.',
    aliases: 'vm virtual machine provisioning no resources available resources exhausted exusted account quota 1001',
  },
  {
    title: 'Customers were signed out in a second tab',
    category: 'Authentication',
    symptom: 'Account 3001. An operator had the dashboard and billing pages open side by side. About 30 minutes after sign-in, the billing tab showed “Session expired” while an unsaved form was still open in the dashboard. Support reproduced the behavior with two tabs.',
    resolution: 'Identity correlated both requests to the same refresh token. One tab rotated it and the other treated the previous token as a sign-out. They coordinated refresh across tabs and verified both tabs stayed signed in through two token expirations.',
    aliases: 'unexpected sign outs logged out second tab token refresh 3001',
  },
  {
    title: 'Checkout returned HTTP 503 after a deployment',
    category: 'Checkout',
    symptom: 'Account 4001. Starting at 17:42 UTC, shoppers received “503 Service Unavailable” when they clicked Place order. Browsing and cart updates still worked. Support confirmed two affected customers had no order confirmation or payment capture.',
    resolution: 'Commerce matched the first errors to a deployment that reduced the database connection pool. They restored the previous pool setting through a rollback and confirmed pool timeouts stopped. Two test purchases returned HTTP 200, each with one order and one payment capture.',
    aliases: 'checkout connection pool 503 4001',
  },
];

const samples = [
  ...featured,
  ...Object.entries(sampleIncidentGroups).flatMap(([category, entries]) =>
    entries.map((entry) => {
      const [title, symptom, resolution, aliases = ''] = entry;
      return { title, category, symptom, resolution, aliases };
    })
  ),
];

export const demoIncidents: IncidentRecord[] = samples.map(({ title, category, symptom, resolution }, index) => ({
  id: index + 1,
  ticketCode: `TKT-${9001 + index}`,
  title,
  category,
  symptom,
  resolution,
  sourceUrl: null,
  // Fixed fictional dates, with the featured records first in the sample timeline.
  createdAt: new Date(Date.UTC(2026, 0, 56 - index)),
}));

const commonWords = new Set('a an and are after about can could did do does during error failed failure for from had has have how i in is it my not of on our returned stopped the their this to was we were what when why with worked working you'.split(' '));

function searchTerms(text: string) {
  return new Set((text.toLowerCase().normalize('NFKD').match(/[a-z0-9]+/g) ?? [])
    .map((word) => word.length > 4 ? word.replace(/(?:ies|s)$/, (suffix) => suffix === 'ies' ? 'y' : '') : word)
    .filter((word) => word.length > 1 && !commonWords.has(word)));
}

const searchIndex = samples.map(({ title, symptom, aliases }) => ({
  primary: searchTerms(`${title} ${aliases}`),
  secondary: searchTerms(symptom),
}));

export function listRecentDemoEvidence(query: string) {
  const requestedCount = query.match(/\b(?:latest|recent|last|newest|most recent) +([1-9]\d*) +/i)
    ?? query.match(/\b([1-9]\d*) +(?:latest|recent|newest|most recent) +/i);
  const recentIncidents = /\b(?:recent|latest|last|newest)\s+(?:[1-9]\d*\s+)?(?:resolved\s+)?incidents\b/i;
  if (!recentIncidents.test(query) || /\bTKT-\d+\b/i.test(query)) return undefined;

  const limit = Math.min(Number(requestedCount?.[1] ?? 5), 10);
  return [...demoIncidents]
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .slice(0, limit)
    .map(({ ticketCode, title, category, symptom, resolution, createdAt }) => ({
      ticketCode, title, category, symptom, resolution,
      similarity: 0,
      sampleDate: createdAt.toISOString().slice(0, 10),
    }));
}

export function findDemoEvidence(query: string) {
  const requestedCodes = new Set(query.toUpperCase().match(/\bTKT-\d+\b/g));
  const terms = [...searchTerms(query)];
  if (!terms.length) return [];
  const minimumMatches = Math.min(terms.length, Math.max(2, Math.ceil(terms.length / 3)));
  const matches = demoIncidents.flatMap((incident, index) => {
    const { primary, secondary } = searchIndex[index];
    const primaryMatches = terms.filter((term) => primary.has(term)).length;
    const secondaryMatches = terms.filter((term) => !primary.has(term) && secondary.has(term)).length;
    const matched = primaryMatches + secondaryMatches;
    const matchesQuery = requestedCodes.size
      ? requestedCodes.has(incident.ticketCode)
      : primaryMatches > 0 && matched >= minimumMatches;
    if (!matchesQuery) return [];

    const { ticketCode, title, category, symptom, resolution } = incident;
    return [{
      score: primaryMatches * 3 + secondaryMatches,
      source: { ticketCode, title, category, symptom, resolution, similarity: 0, matchKind: 'keyword' as const },
    }];
  }).sort((left, right) => right.score - left.score);

  const best = matches[0]?.score ?? 0;
  return matches.filter(({ score }) => score >= best * 0.75).slice(0, 3).map(({ source }) => source);
}
