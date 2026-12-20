export const KINDS = ["page", "block"];
export const MAX_FRAGMENT_LENGTH = 160;

const UID = /^[\w-]{1,128}$/u;
const GRAPH = /^[A-Za-z0-9_-]{1,100}$/u;

function requireKind(kind) {
  if (!KINDS.includes(kind)) throw new Error("invalid kind");
  return kind;
}
function requireFragment(fragment) {
  if (typeof fragment !== "string") throw new Error("invalid fragment");
  const value = fragment.trim();
  if (value.length < 2 || value.length > MAX_FRAGMENT_LENGTH) {
    throw new Error(`search needs 2-${MAX_FRAGMENT_LENGTH} characters`);
  }
  return value;
}

export function queryParts(raw, fallbackKind = "block") {
  requireKind(fallbackKind);
  const value = typeof raw === "string" ? raw : "";
  const match = /^\s*(\(\(|\[\[)([\s\S]*)$/u.exec(value);
  if (!match) return { kind: fallbackKind, fragment: value.trim(), prefix: "" };
  return {
    kind: match[1] === "[[" ? "page" : "block",
    fragment: match[2].trim(),
    prefix: match[1],
  };
}

export function searchArgs(kind, fragment) {
  return ["search", requireKind(kind), requireFragment(fragment)];
}

export function resolveArgs(hit) {
  if (!hit || typeof hit !== "object") throw new Error("invalid hit");
  const { kind, graph, uid } = hit;
  requireKind(kind);
  if (typeof graph !== "string" || !GRAPH.test(graph)) throw new Error("invalid graph");
  if (typeof uid !== "string" || !UID.test(uid)) throw new Error("invalid uid");
  return ["resolve", kind, graph, uid];
}

function parseHit(hit) {
  if (!hit || typeof hit !== "object") throw new Error("invalid hit");
  const { kind, graph, uid, title, text } = hit;
  requireKind(kind);
  if (typeof graph !== "string" || !GRAPH.test(graph)) throw new Error("invalid graph");
  if (typeof uid !== "string" || !UID.test(uid)) throw new Error("invalid uid");
  if (typeof title !== "string" || typeof text !== "string") throw new Error("invalid hit");
  return { kind, graph, uid, title, text };
}

export function parseResponse(stdout, { resolve = false } = {}) {
  let value;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new Error("roam-picker returned invalid JSON");
  }
  if (!value || typeof value !== "object" || !Array.isArray(value.hits)) {
    throw new Error("roam-picker returned invalid results");
  }
  const hits = value.hits.map(parseHit);
  if (resolve && typeof value.copy !== "string") {
    throw new Error("roam-picker returned no copy text");
  }
  return resolve ? { hits, copy: value.copy } : { hits };
}

export function preview(text, limit = 180) {
  const value = typeof text === "string" ? text.replace(/\s+/gu, " ").trim() : "";
  if (value.length <= limit) return value;
  return value.slice(0, Math.max(0, limit - 1)).trimEnd() + "…";
}

export function commandError(result, fallback = "roam-picker failed") {
  const stderr = typeof result?.stderr === "string" ? result.stderr : "";
  const detail = stderr.replace(/\s+/gu, " ").trim();
  if (detail) return detail.slice(0, 240);
  const code = Number.isInteger(result?.code) ? ` (exit ${result.code})` : "";
  return fallback + code;
}
