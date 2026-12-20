import {
  ComposerContextId,
  type ComposerContextRecord,
  type UnknownContextRecord,
} from "@t3tools/contracts";
import {
  collectComposerContextReferences,
  formatComposerContextReference,
  isInsideMarkdownCode,
  sanitizeComposerContextLabel,
} from "@t3tools/shared/composerContextReferences";

import type { Connection } from "./token";

export type RoamKind = "block" | "page" | "vault";
export interface RoamHit {
  path?: string;
  graphId?: string;
  graph: string;
  kind: RoamKind;
  uid: string;
  title: string;
  text: string;
}
export type Target = {
  graph?: string;
  graphId?: string;
  kind: RoamKind;
  uid?: string;
  title?: string;
};
export type Session = {
  scope: string;
  revision: number;
  graphs: { id: string; name: string; connection?: Connection }[];
  folders?: { id: string; name: string }[];
};
export type Occurrence = {
  start: number;
  end: number;
  source: string;
  kind: RoamKind;
  uid?: string;
  title?: string;
  graph?: string;
  graphId?: string;
};
export const roamKind = (kind: string) =>
  kind === "roam-block" || kind === "roam-page" || kind === "roam-vault";

export function vaultId(uid: string) {
  return /^rv1_([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})_[\w-]{43}(?:_[\w-]{43})?$/.exec(
    uid,
  )?.[1];
}
function contextKey(hit: RoamHit) {
  if (hit.kind !== "vault") return key(hit.graph, hit.uid, hit.graphId);
  if (!hit.graphId || vaultId(hit.uid) !== hit.graphId) throw new Error("Invalid vault note");
  return ComposerContextId.make(hit.uid);
}

export function triggerAt(text: string, cursor: number, blocks = true) {
  const tail = text.slice(Math.max(0, cursor - 166), cursor);
  const match = /(?:^|[^\\])(\[\[|\(\()([^\n\r()[\]{}]{0,160})$/.exec(tail);
  if (!match || (!blocks && match[1] === "((") || isInsideMarkdownCode(text, cursor)) return null;
  const query = match[2] ?? "";
  const rangeStart = cursor - query.length - 2;
  if (/(?:\]\(|\{\{[^}]*|!\s*)$/.test(tail.slice(0, tail.length - query.length - 2))) return null;
  return {
    kind: match[1] === "[[" ? ("roam-page" as const) : ("roam-block" as const),
    query,
    rangeStart,
    rangeEnd: cursor,
  };
}

function key(graph: string, uid: string, graphId?: string) {
  const value =
    (graphId ? "rr2_" : "rr1_") +
    btoa(JSON.stringify(graphId ? [graph, uid, graphId] : [graph, uid]))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  if (value.length > 128) throw new Error("Reference too long");
  return ComposerContextId.make(value);
}

export function identity(id: string): { graph: string; uid: string; graphId?: string } | null {
  if (!/^rr[12]_/.test(id)) return null;
  try {
    const [graph, uid, graphId] = JSON.parse(
      atob(id.slice(4).replaceAll("-", "+").replaceAll("_", "/")),
    );
    if (
      typeof graph === "string" &&
      /^[\w-]+$/.test(graph) &&
      typeof uid === "string" &&
      /^[\w-]+$/.test(uid) &&
      (!graphId || (typeof graphId === "string" && /^[\w-]+$/.test(graphId))) &&
      key(graph, uid, graphId) === id
    )
      return { graph, uid, ...(graphId ? { graphId } : {}) };
  } catch {
    return null;
  }
  return null;
}

export function linkFor(hit: RoamHit) {
  const kind = "roam-" + hit.kind;
  const short = hit.kind === "page" ? hit.title : rawFor(hit);
  return formatComposerContextReference({
    kind,
    contextId: contextKey(hit),
    label: short,
  });
}
export const rawFor = (hit: RoamHit) =>
  hit.kind === "vault"
    ? hit.graph + " · " + hit.path + " · " + hit.title
    : hit.kind === "block"
      ? "((" + hit.uid + "))"
      : "[[" + hit.title + "]]";
export const urlFor = (hit: RoamHit) =>
  "https://roamresearch.com/#/app/" +
  encodeURIComponent(hit.graph) +
  "/page/" +
  encodeURIComponent(hit.uid);

export function bareReferences(text: string): Occurrence[] {
  if (!text.includes("((") && !text.includes("[[")) return [];
  const occurrences: Occurrence[] = [];
  const skip =
    /\{\{[^\n]*?\}\}|!?\[(?:[^\n[\]]|\[\[[^\n[\]]*\]\])*\]\([^\n]*?\)(?:\)\))?|\\(?:\[\[|\(\()|\(\(([\w-]{9})\)\)|\[\[([^\r\n[\]]{1,512})\]\]/g;
  for (const m of text.matchAll(skip)) {
    if (!m[1] && !m[2]) continue;
    const range = { start: m.index, end: m.index + m[0].length, source: m[0] };
    occurrences.push(
      m[1] ? { ...range, kind: "block", uid: m[1] } : { ...range, kind: "page", title: m[2]! },
    );
  }
  return occurrences;
}
export function literalReferences(text: string) {
  return bareReferences(text).filter((item) => !isInsideMarkdownCode(text, item.start + 1));
}
export function references(text: string) {
  const chips: Occurrence[] = [];
  for (const ref of collectComposerContextReferences(text)) {
    if (!roamKind(ref.kind)) continue;
    if (ref.kind === "roam-vault") {
      const graphId = vaultId(ref.contextId);
      if (!graphId) throw new Error("Invalid vault reference");
      chips.push({
        start: ref.start,
        end: ref.end,
        source: ref.source,
        kind: "vault",
        graphId,
        uid: ref.contextId,
      });
      continue;
    }
    const binding = identity(ref.contextId);
    if (!binding) throw new Error("Invalid Roam reference");
    chips.push({
      ...binding,
      kind: ref.kind === "roam-page" ? "page" : "block",
      start: ref.start,
      end: ref.end,
      source: ref.source,
    });
  }
  const literals = literalReferences(text).filter(
    (item) => !chips.some((c) => item.start < c.end && item.end > c.start),
  );
  return [...chips, ...literals].toSorted((a, b) => a.start - b.start);
}

export function snapshot(text: string, refs: Occurrence[], hits: RoamHit[]) {
  const records = new Map<string, UnknownContextRecord>();
  let output = "",
    at = 0;
  const fetchedAt = new Date().toISOString();
  for (const ref of refs) {
    const hit = hits.find(
      (h) =>
        (ref.kind === "vault" ? !!ref.graphId : h.graph === ref.graph) &&
        (!ref.graphId || h.graphId === ref.graphId) &&
        h.kind === ref.kind &&
        (ref.uid ? h.uid === ref.uid : h.title === ref.title),
    );
    if (!hit) throw new Error("Unavailable Roam reference");
    const contextId = contextKey(hit);
    const kind = "roam-" + hit.kind;
    const source = rawFor(hit);
    const payload = { ...hit, source, fetchedAt };
    if (JSON.stringify(payload).length > 64000) throw new Error("Roam block too large");
    const record = {
      version: 1 as const,
      contextId,
      kind,
      label: sanitizeComposerContextLabel(source, kind),
      payload,
    };
    records.set(contextId, record);
    output += text.slice(at, ref.start) + formatComposerContextReference(record);
    at = ref.end;
  }
  return { text: output + text.slice(at), records: [...records.values()] };
}
export function readSnapshot(record: ComposerContextRecord | undefined): RoamHit | null {
  if (!record || !roamKind(record.kind) || !("payload" in record)) return null;
  const hit = record.payload as Partial<RoamHit> | null;
  if (record.kind === "roam-vault") {
    const id = vaultId(record.contextId);
    if (
      !id ||
      hit?.kind !== "vault" ||
      hit.uid !== record.contextId ||
      hit.graphId !== id ||
      typeof hit.graph !== "string" ||
      typeof hit.title !== "string" ||
      typeof hit.text !== "string" ||
      typeof hit.path !== "string"
    )
      return null;
    return {
      kind: "vault",
      graph: hit.graph,
      graphId: id,
      title: hit.title,
      text: hit.text,
      path: hit.path,
      uid: hit.uid,
    };
  }
  const binding = identity(record.contextId);
  if (
    !hit ||
    !binding ||
    binding.graph !== hit.graph ||
    binding.graphId !== hit.graphId ||
    binding.uid !== hit.uid ||
    (hit.kind !== "page" && hit.kind !== "block") ||
    record.kind !== "roam-" + hit.kind ||
    typeof hit.title !== "string" ||
    typeof hit.text !== "string"
  )
    return null;
  return {
    ...binding,
    uid: binding.uid,
    kind: hit.kind,
    title: hit.title,
    text: hit.text,
  };
}
