import {
  COMPOSER_CONTEXT_MAX_RECORDS,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  type ComposerContextRecord,
} from "@t3tools/contracts";
import { projectComposerContextForProvider } from "@t3tools/shared/composerContextReferences";
import {
  references,
  snapshot,
  vaultId,
  type RoamKind,
  type Session,
  type RoamHit,
  type Target,
} from "./references";
import { available, manage, read, type Catalog } from "./transport";
import { allowsProject } from "./access";

export const scopeOf = (environment: string, project: string | null | undefined) =>
  JSON.stringify([environment, project]);
const cache = "roam-chat-context.enabled.v2";
const listeners = new Set<() => void>();
const active = new Map<string, Session>();
type CachedCatalog = Pick<Catalog, "folders"> & {
  revision: number;
  graphs: Omit<Catalog["graphs"][number], "checked">[];
};
let encoded: string | undefined;
let catalog: CachedCatalog | undefined;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publish() {
  for (const listener of listeners) listener();
}
function restore() {
  currentChoice()?.finish();
  active.clear();
  catalog = undefined;
  encoded = "";
  try {
    encoded = localStorage.getItem(cache) ?? "[]";
    const stored = JSON.parse(encoded) as Session[] | CachedCatalog;
    if (Array.isArray(stored)) {
      // Earlier desktops cached only explicitly granted sessions.
      for (const s of stored) active.set(s.scope, s);
    } else if (
      Array.isArray(stored.graphs) &&
      stored.graphs.every(
        (g) => Array.isArray(g.scopes) && (!g.allProjects || Array.isArray(g.allProjects.excluded)),
      )
    ) {
      catalog = stored;
    }
  } catch {
    /* Browser storage may be unavailable outside desktop. */
  }
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === cache && available()) {
      restore();
      publish();
    }
  });
export function sessionFor(scope: string) {
  if (!scope || !available()) return null;
  if (encoded === undefined) restore();
  // Resolve lazily so future projects work without enumerating them in Settings.
  if (catalog && !active.has(scope)) {
    const graphs = catalog.graphs
      .filter((graph) => allowsProject(graph, scope))
      .map(({ id, name, connection }) => ({ id, name, ...(connection ? { connection } : {}) }));
    const folders = (catalog.folders ?? [])
      .filter((f) => f.scopes.includes(scope))
      .map(({ id, name }) => ({ id, name }));
    if (graphs.length || folders.length)
      active.set(scope, { scope, revision: catalog.revision, graphs, folders });
  }
  return active.get(scope) ?? null;
}
export function applyCatalog(data: Catalog) {
  if (!available()) throw new Error("desktop");
  const next = JSON.stringify({
    revision: data.revision,
    folders: data.folders?.map(({ id, name, scopes }) => ({ id, name, scopes })),
    graphs: data.graphs
      .toSorted((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ id, name, scopes, allProjects, connection }) => ({
        id,
        name,
        scopes,
        allProjects,
        connection,
      })),
  });
  if (encoded === next && localStorage.getItem(cache) === next) return;
  localStorage.setItem(cache, next);
  restore();
  publish();
}
function check(s: Session) {
  if (sessionFor(s.scope) !== s) throw new Error("stale");
}
async function request(
  s: Session,
  graph: Session["graphs"][number],
  body: object,
  signal?: AbortSignal,
) {
  check(s);
  let hits, incomplete;
  try {
    ({ hits, incomplete } = await read(s, { ...body, id: graph.id }, signal));
  } catch (err) {
    if (err instanceof Error && err.message === "stale")
      await manage({ action: "list" }).then(applyCatalog);
    throw err;
  }
  check(s);
  if (
    !Array.isArray(hits) ||
    !hits.every(
      (h) =>
        h.graph === graph.name &&
        (s.folders?.includes(graph)
          ? h.kind === "vault" && typeof h.path === "string" && vaultId(h.uid) === graph.id
          : h.kind === "page" || h.kind === "block") &&
        typeof h.text === "string" &&
        typeof h.title === "string" &&
        typeof h.uid === "string" &&
        /^[\w-]{1,128}$/.test(h.uid),
    )
  )
    throw new Error("Invalid results");
  return {
    hits: (hits as RoamHit[]).map((h) =>
      graph.id === "legacy-" + graph.name ? h : { ...h, graphId: graph.id },
    ),
    incomplete: incomplete === true,
  };
}
export type Results = { hits: RoamHit[]; failed: string[] };
export function interleave(groups: RoamHit[][]) {
  const hits: RoamHit[] = [];
  for (let rank = 0; rank < 8; rank++)
    for (const group of groups) {
      const hit = group[rank];
      if (hit) hits.push(hit);
    }
  return hits;
}
export type Suggestions = Results & { groups: RoamHit[][]; incomplete: string[] };
export async function search(
  s: Session,
  kind: Exclude<RoamKind, "vault">,
  fragment: string,
  signal: AbortSignal,
  progress?: (result: Suggestions) => void,
  onlineOnly = false,
) {
  const folders = kind === "page" ? (s.folders ?? []) : [];
  const sources = onlineOnly
    ? s.graphs.filter((g) => g.connection !== "desktop")
    : folders.length
      ? [...s.graphs.filter((g) => g.connection === "desktop"), ...folders]
      : s.graphs;
  const groups: RoamHit[][] = sources.map(() => []);
  const failed: string[] = [];
  const incomplete: string[] = [];
  const result = () => ({
    hits: interleave(groups),
    groups: [...groups],
    failed: [...failed],
    incomplete: [...incomplete],
  });
  await Promise.all(
    sources.map(async (graph, i) => {
      try {
        const response = await request(s, graph, { action: "search", kind, fragment }, signal);
        if (response.incomplete) incomplete.push(graph.name);
        groups[i] = response.hits.filter((h) => h.kind === kind || h.kind === "vault");
      } catch {
        failed.push(graph.name);
      }
      check(s);
      if (!signal.aborted) progress?.(result());
    }),
  );
  check(s);
  return result();
}
export async function lookup(s: Session, refs: Target[], signal?: AbortSignal): Promise<Results> {
  const batches = new Map<Session["graphs"][number], Map<string, object>>();
  for (const { graph, graphId, kind, uid, title } of refs) {
    const targets =
      kind === "vault"
        ? (s.folders ?? []).filter((f) => f.id === graphId)
        : graph
          ? s.graphs.filter((g) => g.name === graph && g.id === (graphId ?? "legacy-" + graph))
          : s.graphs;
    if (!targets.length) throw new Error("Disabled graph");
    const ref = uid ? { kind, uid } : { kind, title };
    for (const target of targets) {
      const batch = batches.get(target) ?? new Map<string, object>();
      batch.set(JSON.stringify(ref), ref);
      batches.set(target, batch);
    }
  }
  const failed: string[] = [];
  const hits = await Promise.all(
    [...batches].map(async ([graph, batch]) => {
      try {
        return (await request(s, graph, { action: "resolve", refs: [...batch.values()] }, signal))
          .hits;
      } catch {
        failed.push(graph.name);
        return [];
      }
    }),
  );
  check(s);
  return { hits: hits.flat(), failed };
}

export type Choice = {
  scope: string;
  source: string;
  matches: RoamHit[];
  failed: string[];
  finish: (hit?: RoamHit) => void;
};
let choice: Choice | null = null;
export function currentChoice() {
  return choice;
}
export const cancelled = Symbol("Roam choice cancelled");
function ask(scope: string, source: string, matches: RoamHit[], failed: string[]) {
  if (choice) throw new Error("Already choosing");
  return new Promise<RoamHit>((resolve, reject) => {
    choice = {
      scope,
      source,
      matches,
      failed,
      finish(hit) {
        if (this !== choice) return;
        choice = null;
        publish();
        if (hit && matches.includes(hit)) resolve(hit);
        else reject(cancelled);
      },
    };
    publish();
  });
}
async function resolveDraft(
  s: Session,
  text: string,
  refs: ReturnType<typeof references>,
  valid: () => boolean,
) {
  const { hits, failed } = await lookup(s, refs);
  const selected = new Map<string, RoamHit>();
  const bound = [];
  for (const ref of refs) {
    check(s);
    if (!valid()) throw cancelled;
    if (ref.graph || ref.kind === "vault") {
      bound.push(ref);
      continue;
    }
    let hit = selected.get(ref.source);
    if (!hit) {
      const matches = hits.filter(
        (h) => h.kind === ref.kind && (ref.uid ? h.uid === ref.uid : h.title === ref.title),
      );
      if (!matches.length) throw new Error("Missing reference");
      hit =
        matches.length === 1 && !failed.length
          ? matches[0]!
          : await ask(s.scope, ref.source, matches, failed);
      check(s);
      selected.set(ref.source, hit);
    }
    bound.push({
      ...ref,
      graph: hit.graph,
      uid: hit.uid,
      ...(hit.graphId ? { graphId: hit.graphId } : {}),
    });
  }
  // A choice may have remained open long enough for permissions to change.
  if (selected.size) {
    const data = await manage({ action: "list" });
    if (data.revision !== s.revision) {
      applyCatalog(data);
      throw new Error("stale");
    }
  }
  check(s);
  return snapshot(text, bound, hits);
}
export function prepare(
  scope: string,
  text: string,
  provider: string,
  supported: boolean,
  valid: () => boolean = () => true,
) {
  const s = sessionFor(scope);
  if (!s && !text.includes("t3-context://v1/roam-")) return null;
  const refs = references(text).filter((r) => r.kind === "vault" || r.graph || s?.graphs.length);
  if (!refs.length) return null;
  if (!s || !supported || (provider !== "codex" && provider !== "claudeAgent") || refs.length > 50)
    throw new Error("Unsupported Roam send");
  return resolveDraft(s, text, refs, valid);
}
export function fits(text: string, records: ReadonlyArray<ComposerContextRecord>) {
  return (
    records.length <= COMPOSER_CONTEXT_MAX_RECORDS &&
    projectComposerContextForProvider({ text, records }).length <=
      PROVIDER_SEND_TURN_MAX_INPUT_CHARS
  );
}
