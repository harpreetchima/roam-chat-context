import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync, unlinkSync } from "node:fs";
import { markdown, register, type Folder } from "./markdown.ts";
import { isAbsolute, join } from "node:path";
import { execFile } from "node:child_process";
import { connectGraph, Failure, type Graph, validName } from "./roam.ts";
import { connectionKind, normalizeToken, type Connection } from "./token.ts";
import { requireInput, reference, resolutionBatch, searchFragment } from "./input.ts";
import { allowsProject, scopeEnvironment, validScope, type ProjectAccess } from "./access.ts";

type Credential = { name: string; slot: string };
type Entry = Credential & ProjectAccess & { id: string; checked: number; connection?: Connection };
type Manifest = {
  version: 2 | 3;
  revision: number;
  entries: Entry[];
  folders: Folder[];
  pending: Credential[];
};
type Body = Record<string, unknown>;
export type Vault = {
  get: (entry: Credential) => Promise<string>;
  put: (entry: Credential, token: string) => Promise<void>;
  clear: (entry: Credential) => Promise<void>;
};
function keyring(op: string, entry: Credential, token?: string): Promise<string> {
  const mac = process.platform === "darwin";
  const attributes = ["service", "roam-chat-context-v2", "graph", entry.name, "slot", entry.slot];
  return new Promise((resolve, reject) => {
    const child = execFile(
      mac ? join(import.meta.dirname, "../.tools/keychain") : "secret-tool",
      mac
        ? [op, entry.slot]
        : [
            op,
            ...(op === "store" ? ["--label=Roam Chat Context (" + entry.name + ")"] : []),
            ...attributes,
          ],
      { timeout: 15000, maxBuffer: 8192, encoding: "utf8" },
      (err, out) => {
        if (err) reject(new Failure(423, "locked"));
        else resolve(out.trim());
      },
    );
    child.stdin?.on("error", () => reject(new Failure(423, "locked")));
    child.stdin?.end(token ?? "");
  });
}
export const desktopVault: Vault = {
  get: (entry) => keyring("lookup", entry),
  put: async (entry, token) => {
    await keyring("store", entry, token);
  },
  clear: async (entry) => {
    await keyring("clear", entry);
  },
};
export function atomic(path: string, data: unknown) {
  const temp = path + "." + randomUUID();
  try {
    writeFileSync(temp, JSON.stringify(data), { flag: "wx", mode: 0o600, flush: true });
    renameSync(temp, path);
  } finally {
    try {
      unlinkSync(temp);
    } catch {}
  }
}
function validEnvironment(value: unknown): value is string {
  return typeof value === "string" && validScope(JSON.stringify([value, "project"]));
}

function grant<T extends ProjectAccess>(old: T, { scope, enabled, environment }: Body): T {
  requireInput(typeof enabled === "boolean");
  if (environment !== undefined) {
    requireInput(validEnvironment(environment) && scope === undefined);
    const entry = { ...old };
    if (enabled) {
      entry.scopes = old.scopes.filter((s) => scopeEnvironment(s) !== environment);
      entry.allProjects = { environment, excluded: [] };
    } else {
      requireInput(old.allProjects?.environment === environment);
      delete entry.allProjects;
    }
    return entry;
  }
  requireInput(validScope(scope));
  if (old.allProjects && old.allProjects.environment === scopeEnvironment(scope)) {
    const excluded = old.allProjects.excluded.filter((s) => s !== scope);
    if (!enabled) excluded.push(scope);
    return { ...old, allProjects: { ...old.allProjects, excluded } };
  }
  const scopes = old.scopes.filter((s) => s !== scope);
  if (enabled) scopes.push(scope);
  return { ...old, scopes };
}

export async function verify(graph: Graph, signal: AbortSignal) {
  const marker = "t3-check-" + randomUUID();
  await graph.resolve(
    [
      { kind: "page", title: marker },
      { kind: "block", uid: marker },
    ],
    signal,
  );
  await graph.search("page", marker, signal);
}
export function parseToken(value: unknown) {
  requireInput(typeof value === "string");
  if (!connectionKind(value)) throw new Failure(400, "token-format");
  return normalizeToken(value);
}

async function readGraph(graph: Graph, body: Body, signal: AbortSignal) {
  signal.throwIfAborted();
  if (body.action !== "search") return graph.resolve(resolutionBatch(body).map(reference), signal);
  const { kind } = body;
  requireInput(kind === "block" || kind === "page");
  return (await graph.search(kind, searchFragment(body.fragment), signal))
    .slice(0, 8)
    .map((hit) => ({ ...hit, text: hit.text.slice(0, 200) }));
}

export function openCatalog(dir: string, vault: Vault, create = connectGraph) {
  const file = join(dir, "graphs.json");
  let db: Manifest;
  try {
    db = JSON.parse(readFileSync(file, "utf8"));
    requireInput(
      (db.version === 2 || db.version === 3) &&
        Array.isArray(db.entries) &&
        Array.isArray(db.pending) &&
        Number.isSafeInteger(db.revision),
    );
    if (db.version === 2 && db.folders === undefined) db.folders = [];
    requireInput(Array.isArray(db.folders));
    for (const row of db.folders) {
      requireInput(
        typeof row.root === "string" &&
          isAbsolute(row.root) &&
          typeof row.name === "string" &&
          typeof row.id === "string" &&
          !("allProjects" in row) &&
          Array.isArray(row.scopes) &&
          row.scopes.every(validScope),
      );
    }
    for (const row of db.entries) {
      requireInput(
        validName(row.name) &&
          typeof row.id === "string" &&
          (row.connection === undefined ||
            row.connection === "desktop" ||
            row.connection === "cloud") &&
          Array.isArray(row.scopes) &&
          row.scopes.every(validScope),
      );
      const policy = row.allProjects;
      if (policy !== undefined) {
        requireInput(
          validEnvironment(policy.environment) &&
            Array.isArray(policy.excluded) &&
            policy.excluded.every((s) => scopeEnvironment(s) === policy.environment) &&
            row.scopes.every((s) => scopeEnvironment(s) !== policy.environment),
        );
      }
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Invalid graph catalog");
    db = { version: 2, revision: 0, entries: [], folders: [], pending: [] };
  }
  let changing = false;
  const current = new Map<string, AbortController>();
  const metadata = (e: Entry) => ({ name: e.name, id: e.id });
  // Learn legacy kinds on a successful saved-key test, without touching disk or
  // opening the keyring simply to render Settings. Slots change on replacement.
  const identified = new Map<string, Connection>();
  const connectionOf = (e: Entry) => e.connection ?? identified.get(e.slot);
  function list() {
    return {
      revision: db.revision,
      cleanup: db.pending.length,
      folders: db.folders.map(({ id, name, scopes }) => ({ id, name, scopes })),
      graphs: db.entries.map((e) => ({
        ...metadata(e),
        scopes: e.scopes,
        checked: e.checked,
        connection: connectionOf(e),
        ...(e.allProjects ? { allProjects: e.allProjects } : {}),
      })),
    };
  }
  function commit(next: Manifest) {
    // A pre-vault helper must reject catalogs with folder grants on rollback.
    next.version = next.folders.length ? 3 : 2;
    atomic(file, next);
    db = next;
  }
  function changed(entries: Entry[], pending = db.pending, folders = db.folders) {
    commit({ ...db, entries, pending, folders, revision: db.revision + 1 });
    for (const controller of current.values()) controller.abort();
    current.clear();
  }
  async function cleanup() {
    for (const ref of db.pending) {
      try {
        await vault.clear(ref);
      } catch {
        continue;
      }
      commit({
        ...db,
        pending: db.pending.filter((e) => e.slot !== ref.slot || e.name !== ref.name),
      });
    }
  }
  // Never infer project authorization from a keyring entry or the order of the graph list.
  async function manage(body: Body, signal: AbortSignal) {
    const { action, id, revision } = body;
    if (action === "list") return list();
    if (changing || revision !== db.revision) throw new Failure(409, "stale");
    changing = true;
    try {
      if (action === "cleanup") {
        await cleanup();
        return list();
      }
      if (action === "folder") {
        const info = await register(body.root, db.folders);
        signal.throwIfAborted();
        changed(db.entries, db.pending, [...db.folders, { ...info, id: randomUUID(), scopes: [] }]);
        return list();
      }
      const folder = db.folders.find((e) => e.id === id);
      if (folder) {
        requireInput(action === "remove" || (action === "grant" && body.environment === undefined));
        changed(
          db.entries,
          db.pending,
          action === "remove"
            ? db.folders.filter((e) => e !== folder)
            : db.folders.map((e) => (e === folder ? grant(e, body) : e)),
        );
        return list();
      }
      const old = db.entries.find((e) => e.id === id);
      if (id !== undefined && !old) throw new Failure(409, "stale");
      if (action === "remove" && old) {
        changed(
          db.entries.filter((e) => e !== old),
          [...db.pending, { name: old.name, slot: old.slot }],
        );
        await cleanup();
        return list();
      }
      if (action === "grant" && old) {
        changed(db.entries.map((e) => (e === old ? grant(e, body) : e)));
        return list();
      }
      requireInput(action === "test" || action === "save");
      const name = old?.name ?? body.name;
      requireInput(
        typeof name === "string" && validName(name) && (!old || !body.name || name === body.name),
      );
      if (!old && db.entries.some((e) => e.name === name)) throw new Failure(409, "duplicate");
      const token =
        action === "test" && old && body.token === undefined
          ? await vault.get(old)
          : parseToken(body.token);
      await verify(create(name, token), signal);
      signal.throwIfAborted();
      const connection = connectionKind(token);
      if (action === "test") {
        if (old && body.token === undefined && connection) identified.set(old.slot, connection);
        return list();
      }
      let entry: Entry = {
        name,
        id: old?.id ?? randomBytes(9).toString("base64url"),
        slot: randomUUID(),
        scopes: old?.scopes ?? [],
        ...(old?.allProjects ? { allProjects: old.allProjects } : {}),
        checked: Date.now(),
        connection,
      };
      if (!old && body.environment !== undefined) {
        entry = grant(entry, { ...body, enabled: true });
      } else if (!old && body.scope !== undefined) {
        requireInput(validScope(body.scope));
        entry.scopes = [body.scope];
      }
      // Record a pending slot before writing. A crash must not replace a good key.
      if (action === "save") {
        const ref = { name, slot: entry.slot };
        commit({ ...db, pending: [...db.pending, ref] });
        try {
          await vault.put(ref, token);
          if ((await vault.get(ref)) !== token) throw new Failure(423, "locked");
          signal.throwIfAborted();
        } catch (err) {
          await cleanup();
          throw err;
        }
      }
      const pending = db.pending.filter((e) => e.slot !== entry.slot || e.name !== entry.name);
      if (old) pending.push({ name, slot: old.slot });
      changed(
        old ? db.entries.map((e) => (e === old ? entry : e)) : [...db.entries, entry],
        pending,
      );
      await cleanup();
      return list();
    } finally {
      changing = false;
    }
  }
  function access(scope: string) {
    requireInput(validScope(scope));
    return {
      revision: db.revision,
      folders: db.folders
        .filter((e) => allowsProject(e, scope))
        .map(({ id, name }) => ({ id, name })),
      graphs: db.entries.filter((e) => allowsProject(e, scope)).map(metadata),
    };
  }
  async function read(scope: string, revision: number, body: Body, signal: AbortSignal) {
    const entry =
      db.folders.find((e) => e.id === body.id) ?? db.entries.find((e) => e.id === body.id);
    if (revision !== db.revision) throw new Failure(409, "stale");
    if (!entry || !allowsProject(entry, scope)) throw new Failure(403, "forbidden");
    if (!current.has(entry.id)) current.set(entry.id, new AbortController());
    signal = AbortSignal.any([signal, current.get(entry.id)!.signal]);
    if ("root" in entry) {
      const result = await markdown(entry, body, signal);
      if (revision !== db.revision || signal.aborted) throw new Failure(409, "stale");
      return result;
    }
    // Older frontends search every graph without asking about online suggestions.
    if (
      body.action === "search" &&
      body.kind === "page" &&
      body.onlineOnly !== true &&
      connectionOf(entry) !== "desktop" &&
      db.folders.some((folder) => allowsProject(folder, scope))
    )
      throw new Failure(403, "forbidden");
    const hits = await readGraph(create(entry.name, await vault.get(entry)), body, signal);
    if (revision !== db.revision || signal.aborted) throw new Failure(409, "stale");
    return { hits };
  }
  return { manage, access, read, list };
}
export type Catalog = ReturnType<typeof openCatalog>;
