export function isDemoMode() {
  return process.env.DEMO_MODE === 'true';
}

export function isDemoChatEnabled() {
  return isDemoMode() || process.env.PUBLIC_DEMO_CHAT === 'true';
}
