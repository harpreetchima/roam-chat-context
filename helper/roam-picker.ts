#!/usr/bin/env node
// One-shot helper for local picker clients. Only the helper opens the keyring.
import { randomUUID } from "node:crypto";
import { realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { atomic, desktopVault, openCatalog, type Vault } from "./catalog.ts";
import { pickerAccess } from "./picker-access.ts";
import { validName, validUid, type Hit } from "./roam.ts";

const usage =
  "Usage: roam-picker [--project /path] allow|revoke GRAPH, search page|block TEXT, or resolve page|block GRAPH UID";
class PickerError extends Error {}

type Options = {
  dir: string;
  cwd: string;
  vault: Vault;
  create?: Parameters<typeof openCatalog>[2];
  confirm: (prompt: string) => Promise<boolean>;
};

function citation(hit: Hit) {
  const page = `[[${hit.title}]]`;
  return hit.kind === "page"
    ? `${page} (Roam: ${hit.graph}, page ${hit.uid})`
    : `${hit.text}\n— ${page} (Roam: ${hit.graph}, ((${hit.uid})))`;
}

export async function picker(
  argv: string[],
  { dir, cwd, vault, create, confirm }: Options,
): Promise<{ hits: Hit[]; copy?: string }> {
  const explicit = argv[0] === "--project";
  const path = explicit ? argv[1] : cwd;
  if (!path || !isAbsolute(path)) throw new PickerError(usage);
  const project = realpathSync(path);
  if (!statSync(project).isDirectory()) throw new PickerError(usage);
  const args = explicit ? argv.slice(2) : argv;
  const [action, kind, value, uid] = args;
  const { file, grant } = pickerAccess(dir, project);
  const catalog = openCatalog(dir, vault, create);
  const { graphs, revision } = catalog.list();
  if (action === "allow" || action === "revoke") {
    const name = kind;
    if (args.length !== 2 || !validName(name)) throw new PickerError(usage);
    if (action === "revoke") {
      rmSync(file(name), { force: true });
    } else {
      const entry = graphs.find((g) => g.name === name);
      if (!entry) throw new PickerError("Add the graph in T3 Settings → Roam Research first.");
      if (
        !(await confirm(`Allow picker searches of ${name} in ${JSON.stringify(project)}? [y/N] `))
      )
        throw new PickerError("Access request cancelled.");
      atomic(file(name), { id: entry.id, project, nonce: randomUUID() });
    }
    return { hits: [] };
  }
  if (
    (kind !== "page" && kind !== "block") ||
    !(
      (action === "search" &&
        args.length === 3 &&
        value.trim().length >= 2 &&
        value.length <= 160) ||
      (action === "resolve" && args.length === 4 && validName(value) && validUid(uid))
    )
  )
    throw new PickerError(usage);
  const selected = graphs.flatMap((entry) => {
    if (action === "resolve" && entry.name !== value) return [];
    const nonce = grant(entry);
    return nonce ? [{ entry, nonce }] : [];
  });
  if (!selected.length)
    throw new PickerError("No access. Run roam-picker allow GRAPH in this project.");
  const signal = AbortSignal.timeout(10000);
  const results = await Promise.all(
    selected.map(({ entry, nonce }) =>
      catalog.readPicker(
        project,
        nonce,
        revision,
        action === "search"
          ? { id: entry.id, action, kind, fragment: value }
          : { id: entry.id, action, refs: [{ kind, uid }] },
        signal,
      ),
    ),
  );
  // Each invocation has its own snapshot. Fail closed if a key, access rule
  // or picker grant changed while waiting for a graph.
  if (
    openCatalog(dir, vault, create).list().revision !== revision ||
    selected.some(({ entry, nonce }) => grant(entry) !== nonce)
  )
    throw new PickerError("Access changed. Search again.");
  const hits = results.flatMap((result) => result.hits);
  if (action === "search") return { hits };
  if (hits.length !== 1) throw new PickerError("Reference no longer available. Search again.");
  return { hits, copy: citation(hits[0]) };
}

async function confirm(prompt: string) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await rl.question(prompt)).trim());
  } finally {
    rl.close();
  }
}

if (import.meta.main) {
  process.umask(0o077);
  const dir = join(
    process.env.XDG_STATE_HOME || join(homedir(), ".local/state"),
    "roam-chat-context",
  );
  try {
    const result = await picker(process.argv.slice(2), {
      dir,
      cwd: process.cwd(),
      vault: desktopVault,
      confirm,
    });
    console.log(JSON.stringify(result));
  } catch (err) {
    console.error(
      err instanceof PickerError
        ? err.message
        : "Roam unavailable. Check the project path and graph connection in T3 Settings.",
    );
    process.exitCode = 1;
  }
}
