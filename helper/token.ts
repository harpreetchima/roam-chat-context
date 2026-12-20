// Shared by the masked Settings input and the helper. Only the helper chooses a route.
export type Connection = "cloud" | "desktop";

export function normalizeToken(value: string) {
  return value.trim().replace(/^Bearer\s+/i, "");
}

export function connectionKind(value: string): Connection | undefined {
  const match = /^roam-graph-(local-)?token-[\w-]{1,1024}$/.exec(normalizeToken(value));
  if (!match) return undefined;
  return match[1] ? "desktop" : "cloud";
}
