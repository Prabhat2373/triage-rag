import { incidentsEnabled } from '@/features/incidents/config';

export function isDemoMode() {
  return incidentsEnabled() && process.env.DEMO_MODE === 'true';
}

export function isDemoChatEnabled() {
  return incidentsEnabled() && (isDemoMode() || process.env.PUBLIC_DEMO_CHAT === 'true');
}
