// uvx resolves eyas-mcp's Python packages from the index on every spawn, so
// without a cutoff a release published minutes ago would run right away. The
// cutoff is a whole UTC day, so it stays the same all day and uv's cache holds.
export function uvExcludeNewer(minAgeDays: number, now: Date = new Date()): string {
  const cutoff = new Date(now.getTime() - minAgeDays * 86_400_000);
  return `${cutoff.toISOString().slice(0, 10)}T00:00:00Z`;
}
