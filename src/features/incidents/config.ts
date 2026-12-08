export function incidentsEnabled() {
  return process.env.ENABLE_INCIDENTS?.trim().toLowerCase() !== 'false';
}
