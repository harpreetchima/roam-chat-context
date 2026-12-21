import { markdown, noteId } from "./markdown.ts";
import { request } from "node:http";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  opendirSync,
  renameSync,
  realpathSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCatalog, type Vault } from "./catalog.ts";
import { demo, Failure, type Graph } from "./roam.ts";
import { listenV2 } from "./listener.ts";
import { importSecret, open, seal, type Identity, secret } from "./wire.ts";
const scope = JSON.stringify(["local", "project"]);
const token = "roam-graph-token-fixture";
const signal = () => AbortSignal.timeout(4000);
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "connector-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const keys = new Map<string, string>();
  const vault: Vault = {
    get: async (e) => {
      const key = keys.get(e.slot);
      if (!key) throw new Failure(423, "locked");
      return key;
    },
    put: async (e, key) => {
      keys.set(e.slot, key);
    },
    clear: async (e) => {
      keys.delete(e.slot);
    },
  };
  const source = (name: string, value: string): Graph => {
    if (!value.startsWith(token)) throw new Failure(403, "reauthorize");
    return demo(name as "Demo" | "Other");
  };
  const catalog = openCatalog(dir, vault, source);
  const change = (action: string, body: object = {}) =>
    catalog.manage({ action, revision: catalog.list().revision, ...body }, signal());
  return { dir, keys, vault, source, catalog, change };
}
test("explicit assignments persist and stale writes fail", async (t) => {
  const { dir, keys, vault, source, change, catalog } = fixture(t);
  await assert.rejects(change("import", { name: "Demo" }), /invalid-input/);
  const first = await change("save", { name: "Demo", token, scope });
  assert.ok(first.graphs[0].id);
  assert.equal(keys.size, 1);
  await assert.rejects(change("save", { name: "Demo", token }), /duplicate/);
  await assert.rejects(change("remove", { id: first.graphs[0].id, revision: 0 }), /stale/);
  await change("test", { name: "Other", token });
  assert.equal(keys.size, 1);
  await change("save", { name: "Other", token });
  assert.equal(catalog.access(scope).graphs.length, 1);
  assert.equal(catalog.access(JSON.stringify(["another", "project"])).graphs.length, 0);
  assert.deepEqual(openCatalog(dir, vault, source).list(), catalog.list());
  assert.ok(!readFileSync(join(dir, "graphs.json"), "utf8").includes(token));
  assert.equal(statSync(join(dir, "graphs.json")).mode & 0o777, 0o600);
});
test("failed tests and interrupted replacements leave working keys and grants intact", async (t) => {
  const { keys, vault, change, catalog } = fixture(t);
  const first = await change("save", { name: "Demo", token, scope });
  const id = first.graphs[0].id;
  await assert.rejects(change("save", { id, token: "roam-graph-token-no" }), /reauthorize/);
  const original = vault.get;
  vault.get = async () => {
    throw new Error("locked");
  };
  await assert.rejects(change("save", { id, token: token + "2" }), /locked/);
  vault.get = original;
  assert.deepEqual(catalog.list(), first);
  const next = await change("save", { id, token: token + "2" });
  assert.equal(next.graphs[0].id, id);
  assert.deepEqual(next.graphs[0].scopes, [scope]);
  assert.deepEqual([...keys.values()], [token + "2"]);
  const clear = vault.clear;
  vault.clear = async () => {
    throw new Error("locked");
  };
  assert.equal((await change("remove", { id })).cleanup, 1);
  assert.deepEqual(catalog.access(scope).graphs, []);
  vault.clear = clear;
  assert.equal((await change("cleanup")).cleanup, 0);
  assert.equal(keys.size, 0);
});
test("revoking a project discards concurrent results and refuses old sessions", async (t) => {
  const { vault, change, catalog } = fixture(t);
  const first = await change("save", { name: "Demo", token, scope });
  const id = first.graphs[0].id;
  const wait = Promise.withResolvers<string>();
  vault.get = () => wait.promise;
  const search = { id, action: "search", kind: "page", fragment: "Pa" };
  const pending = catalog.read(scope, first.revision, search, signal());
  const next = await change("grant", { id, scope, enabled: false });
  wait.resolve(token);
  await assert.rejects(pending);
  await assert.rejects(catalog.read(scope, first.revision, search, signal()), /stale/);
  await assert.rejects(catalog.read(scope, next.revision, search, signal()), /forbidden/);
});
test("v2 requires the right origin and proof, rejects replay, isolates project tickets and forgets trust", async (t) => {
  const { dir, catalog, change } = fixture(t);
  await change("save", { name: "Demo", token, scope });
  let code = "";
  const start = () =>
    listenV2(catalog, dir, {
      port: 0,
      onCode: (v) => {
        code = v ?? "";
      },
    });
  let server = await start();
  t.after(() => server.close());
  const post = (body: string, origin = "t3code://app") =>
    fetch("http://127.0.0.1:" + server.port + "/v2/" + (body ? "rpc" : "hello"), {
      headers: { origin, "content-type": "application/jose" },
      method: "POST",
      body,
      signal: signal(),
    });
  assert.equal((await post("x", "https://example.org")).status, 403);
  assert.equal((await post("x", "t3code-dev://app")).status, 403);
  assert.equal((await post("x")).status, 401);
  let replay = "";
  async function rpc(actor: Identity, body: object) {
    const id = secret();
    const boot = await (await post("")).text();
    replay = await seal(actor, "request/" + boot, body, id);
    assert.ok(!replay.includes(token) && !replay.includes("Demo"));
    const response = await post(replay);
    if (response.status === 401) throw new Error("unauthorized");
    const text = await response.text();
    await assert.rejects(open(actor, "response/" + secret(), text));
    return (await open(actor, "response/" + id, text)).data as { error?: string; result: any };
  }
  await server.issue();
  const pairing = { id: "enroll", key: await importSecret(code) };
  const { result } = await rpc(pairing, { action: "enroll" });
  assert.equal(code, "");
  await assert.rejects(rpc(pairing, { action: "enroll" }), /unauthorized/);
  const device = { id: result.id, key: await importSecret(result.secret) };
  const { result: ticket } = await rpc(device, { action: "session", scope });
  assert.equal((await post(replay)).status, 401);
  const read = { id: ticket.id, key: await importSecret(ticket.secret) };
  const id = ticket.graphs[0].id;
  assert.equal((await rpc(read, { action: "list" })).error, "forbidden");
  assert.equal((await rpc(read, { action: "save", id, token })).error, "invalid-input");
  const search = { action: "search", kind: "page", fragment: "Pa", id };
  assert.equal((await rpc(read, search)).result.hits[0].title, "Page A");
  await rpc(device, { action: "list" });
  await server.close();
  server = await start();
  assert.equal((await post(replay)).status, 401);
  await assert.rejects(rpc(read, search), /unauthorized/);
  assert.equal((await rpc(device, { action: "list" })).result.graphs.length, 1);
  await rpc(device, { action: "forget" });
  await assert.rejects(rpc(device, { action: "list" }), /unauthorized/);
  assert.equal(catalog.list().graphs.length, 1);
});

test("native headers allow the handshake only, never unauthenticated reads", async (t) => {
  const { catalog, dir } = fixture(t);
  const server = await listenV2(catalog, dir, { port: 0, onCode: () => {} });
  t.after(() => server.close());
  const post = (path: string, headers: Record<string, string>) =>
    new Promise<number>((resolve, reject) => {
      const req = request("http://127.0.0.1:" + server.port + path, {
        method: "POST",
        headers: { "content-type": "application/jose", ...headers },
      }, (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      req.on("error", reject);
      req.end("invalid");
    });
  const native = { "user-agent": "Mozilla/5.0 T3Code/0.1.17 Electron/44.12.2" };
  for (const headers of [
    {}, { ...native, origin: "null" }, { ...native, origin: "https://other.example" },
    { ...native, "sec-fetch-site": "cross-site" }, { ...native, referer: "https://other.example" },
  ]) assert.equal(await post("/v2/hello", headers), 403);
  assert.equal(await post("/v2/hello", native), 200);
  assert.equal(await post("/v2/rpc", native), 401);
  assert.equal(await post("/v1/pair", native), 404);
});

test("legacy saves without an environment stay restricted and removal changes identity", async (t) => {
  const { catalog, change } = fixture(t);
  const first = await change("save", { name: "Demo", token });
  const id = first.graphs[0].id;
  assert.equal(catalog.access(scope).graphs.length, 0);
  await change("grant", { id, scope, enabled: true });
  assert.equal(catalog.access(scope).graphs.length, 1);
  await change("remove", { id });
  const second = await change("save", { name: "Demo", token });
  assert.notEqual(id, second.graphs[0].id);
  assert.equal(catalog.access(scope).graphs.length, 0);
});

test("local defaults cover future projects, with durable per-graph exclusions", async (t) => {
  const { dir, vault, source, catalog, change } = fixture(t);
  const environment = "local";
  const future = JSON.stringify([environment, "future"]);
  const remote = JSON.stringify(["remote", "project"]);
  const first = await change("save", { name: "Demo", token, environment });
  const id = first.graphs[0].id;
  const search = { id, action: "search", kind: "page", fragment: "Pa" };
  assert.equal(catalog.access(scope).graphs.length, 1);
  assert.equal(catalog.access(future).graphs.length, 1);
  assert.deepEqual(catalog.access(remote).graphs, []);
  assert.equal((await catalog.read(future, first.revision, search, signal())).hits[0].title, "Page A");
  for (const invalid of [remote, '["local",null]', '["local",""]', "local"]) {
    await assert.rejects(catalog.read(invalid, first.revision, search, signal()), /forbidden/);
  }
  await change("grant", { id, scope, enabled: false });
  await assert.rejects(catalog.read(scope, first.revision, search, signal()), /stale/);
  await change("save", { id, token: token + "2" });
  await change("save", { name: "Other", token, environment });
  const restored = openCatalog(dir, vault, source);
  assert.equal(restored.access(future).graphs.length, 2);
  assert.deepEqual(restored.access(scope).graphs.map((g) => g.name), ["Other"]);
  await assert.rejects(restored.read(scope, restored.list().revision, search, signal()), /forbidden/);
  await change("grant", { id, scope, enabled: true });
  assert.equal(catalog.access(scope).graphs.length, 2);
});

test("existing grants require opt-in, and a default can be switched back to selected projects", async (t) => {
  const { catalog, change } = fixture(t);
  const environment = "local";
  const future = JSON.stringify([environment, "future"]);
  const first = await change("save", { name: "Demo", token, scope });
  const id = first.graphs[0].id;
  assert.deepEqual(catalog.access(future).graphs, []);
  for (const invalid of ["", null, 7, " ".repeat(2)]) {
    await assert.rejects(change("grant", { id, environment: invalid, enabled: true }), /invalid-input/);
  }
  await assert.rejects(change("grant", { id, environment, scope, enabled: true }), /invalid-input/);
  await change("grant", { id, environment, enabled: true });
  assert.equal(catalog.access(future).graphs.length, 1);
  await change("grant", { id, environment, enabled: false });
  assert.deepEqual(catalog.access(scope).graphs, []);
  await change("grant", { id, scope, enabled: true });
  assert.equal(catalog.access(scope).graphs.length, 1);
  assert.deepEqual(catalog.access(future).graphs, []);
});

test("vaults require explicit project access and re-adding never restores old IDs", async (t) => {
  const { dir, vault, source, catalog, change } = fixture(t);
  const root = join(dir, "Notes");
  mkdirSync(root);
  mkdirSync(join(dir, "other/Notes"), { recursive: true });
  await assert.rejects(change("folder", { root: "relative" }), /invalid-input/);
  await assert.rejects(change("folder", { root: join(dir, "missing") }), /folder/);
  const first = await change("folder", { root });
  const { id } = first.folders[0];
  assert.deepEqual(first.folders, [{ id, name: "Notes", scopes: [] }]);
  assert.deepEqual(catalog.access(scope).folders, []);
  await assert.rejects(change("folder", { root: join(root, ".") }), /duplicate-folder/);
  const other = await change("folder", { root: join(dir, "other/Notes") });
  assert.equal(other.folders[1].name, "Notes (2)");
  await assert.rejects(
    change("grant", { id, environment: "local", enabled: true }),
    /invalid-input/,
  );
  const grant = await change("grant", { id, scope, enabled: true });
  const restarted = openCatalog(dir, vault, source);
  assert.deepEqual(restarted.list(), grant);
  assert.deepEqual(restarted.access(scope).folders, [{ id, name: "Notes" }]);
  const search = { action: "search", kind: "page", fragment: "test", id };
  await assert.rejects(
    catalog.read('["remote","project"]', grant.revision, search, signal()),
    /forbidden/,
  );
  const pending = catalog.read(scope, grant.revision, search, signal());
  await change("grant", { id, scope, enabled: false });
  await assert.rejects(pending);
  await change("remove", { id });
  const again = await change("folder", { root });
  assert.notEqual(again.folders[1].id, id);
  await assert.rejects(catalog.read(scope, again.revision, search, signal()), /forbidden/);
});

async function vaultGraph(t: TestContext) {
  const { dir, vault, keys, change } = fixture(t);
  const { id } = (await change("save", { name: "Demo", token, scope })).graphs[0];
  const folder = (await change("folder", { root: dir })).folders[0];
  const { revision } = await change("grant", { id: folder.id, scope, enabled: true });
  const page = { id, action: "search", kind: "page", fragment: "Pa" };
  return { dir, vault, keys, revision, page };
}

test("a vault grant requires explicit online consent even from an older page picker", async (t) => {
  const { dir, vault, revision, page } = await vaultGraph(t);
  const graph = demo("Demo");
  const searches = t.mock.method(graph, "search");
  const catalog = openCatalog(dir, vault, () => graph);
  const read = (body: object) => catalog.read(scope, revision, body, signal());
  await assert.rejects(read(page), /forbidden/);
  for (const onlineOnly of [false, "true", 1])
    await assert.rejects(read({ ...page, onlineOnly }), /forbidden/);
  assert.equal(searches.mock.callCount(), 0);
  assert.equal((await read({ ...page, onlineOnly: true })).hits[0].title, "Page A");
  await assert.rejects(read(page), /forbidden/);
  assert.equal(searches.mock.callCount(), 1);
  assert.equal((await read({ ...page, kind: "block", fragment: "venue" })).hits[0].kind, "block");
  const refs = [{ kind: "page", title: "Page A" }];
  assert.equal((await read({ id: page.id, action: "resolve", refs })).hits[0].title, "Page A");
});

test("legacy graphs stay offline for vault suggestions until identified as Desktop", async (t) => {
  const { dir, vault, keys, revision, page } = await vaultGraph(t);
  const file = join(dir, "graphs.json");
  const saved = JSON.parse(readFileSync(file, "utf8"));
  delete saved.entries[0].connection;
  keys.set(saved.entries[0].slot, "roam-graph-local-token-fixture");
  writeFileSync(file, JSON.stringify(saved));
  const catalog = openCatalog(dir, vault, () => demo("Demo"));
  await assert.rejects(catalog.read(scope, revision, page, signal()), /forbidden/);
  await catalog.manage({ action: "test", id: page.id, revision }, signal());
  assert.equal((await catalog.read(scope, revision, page, signal())).hits[0].title, "Page A");
});

test("a truncated Obsidian policy blocks suggestions and previously selected notes", async (t) => {
  const { dir, change, catalog } = fixture(t);
  mkdirSync(join(dir, ".obsidian"));
  writeFileSync(join(dir, ".gitignore"), "");
  writeFileSync(join(dir, "Private.md"), "secret");
  const { id } = (await change("folder", { root: dir })).folders[0];
  const { revision } = await change("grant", { id, scope, enabled: true });
  const query = { id, action: "search", kind: "page", fragment: "Private" };
  const search = () => catalog.read(scope, revision, query, signal());
  const { hits } = await search();
  assert.equal(hits.length, 1);
  const read = () => catalog.read(scope, revision, { id, action: "resolve", refs: hits }, signal());
  const config = join(dir, ".obsidian/app.json");
  writeFileSync(config, JSON.stringify({ userIgnoreFilters: ["Private"] }));
  assert.deepEqual((await search()).hits, []);
  await assert.rejects(read(), /missing/);
  writeFileSync(config, "");
  await assert.rejects(search(), SyntaxError);
  await assert.rejects(read(), SyntaxError);
});

test("vault paths stay local and fresh policies apply to both headers and selected bodies", async (t) => {
  const { dir, catalog, change } = fixture(t);
  const root = join(dir, "Notes");
  for (const sub of ["Plans", ".obsidian", ".hidden", "Archive"])
    mkdirSync(join(root, sub), { recursive: true });
  const put = (path: string, text = "Secret") => writeFileSync(join(root, path), text);
  put(".gitignore", "*.md\n!Plans/other.md\n");
  put("Plans/.gitignore", "!*.md\nprivate.md\n");
  put(
    ".obsidian/app.json",
    JSON.stringify({ userIgnoreFilters: ["", null, 42, "Archive/", "/[/", "Plans/tmp", "/draft\\.md$/"] }),
  );
  for (const path of [
    "Plans/private.md",
    "Plans/tmp.md",
    "Plans/draft.md",
    "Plans/.dot.md",
    "hidden.md",
    "Archive/x.md",
    ".hidden/y.md",
  ])
    put(path);
  const text = "\uFEFF---\r\ntitle: 'Cafe\u0301 outline'\r\n---\r\nSecret body [[Invisible]]";
  put("Plans/001.MD", text);
  put("Plans/other.md", "---\ntitle: [list]\n---\nSecret");
  symlinkSync(join(root, "Plans/001.MD"), join(root, "Plans/alias.md"));
  const { id } = (await change("folder", { root })).folders[0];
  const { revision } = await change("grant", { id, scope, enabled: true });
  const search = async (fragment: string) =>
    (
      await catalog.read(
        scope,
        revision,
        { action: "search", kind: "page", id, fragment },
        signal(),
      )
    ).hits;
  const uid = noteId(id, "Plans/001.MD", statSync(join(root, "Plans/001.MD"), { bigint: true }));
  const hit = {
    graph: "Notes",
    uid,
    kind: "vault",
    title: "Café outline",
    path: "Plans/001.MD",
    text: "",
  };
  assert.deepEqual(await search("CAFÉ"), [hit]);
  assert.deepEqual(await search("001"), [hit]);
  assert.equal((await search("other"))[0].title, "other");
  assert.deepEqual(await search("Secret"), []);
  for (const fragment of ["private", "tmp", "draft", "hidden", "Archive/x"]) {
    assert.deepEqual(await search(fragment), []);
  }
  put("Plans/tmp-sibling.md", "");
  assert.deepEqual(await search("tmp-sibling"), []); // Prefix excludes siblings too.
  put("Plans/sibling.md", "");
  assert.equal((await search("sibling"))[0].path, "Plans/sibling.md");
  put("Plans/Cafe\u0301.md", "");
  mkdirSync(join(root, "Plans/nested/draft.md"), { recursive: true });
  put("Plans/nested/draft.md/allowed.md", "");
  assert.equal((await search("allowed"))[0].path, "Plans/nested/draft.md/allowed.md");
  put(".obsidian/app.json", JSON.stringify({ userIgnoreFilters: ["Plans/Café"] }));
  assert.equal((await search("Café")).some((item) => item.path === "Plans/Cafe\u0301.md"), false);

  const read = (uid: string) =>
    catalog.read(
      scope,
      revision,
      { id, action: "resolve", refs: [{ kind: "vault", uid }] },
      signal(),
    );
  put(".obsidian/app.json", JSON.stringify({ userIgnoreFilters: [] }));
  assert.deepEqual((await read(uid)).hits, [{ ...hit, text }]);
  put(".obsidian/app.json", JSON.stringify({ userIgnoreFilters: ["Plans/001"] }));
  await assert.rejects(read(uid), /missing/);
  put(".obsidian/app.json", JSON.stringify({ userIgnoreFilters: "invalid" }));
  await assert.rejects(search("CAFÉ"), /invalid-input/);
  await assert.rejects(read(uid), /invalid-input/);
  put(".obsidian/app.json", JSON.stringify({ userIgnoreFilters: ["", null, 42, "Archive/", "/[/", "Plans/tmp", "/draft\\.md$/"] }));
  for (const path of [
    "Plans/private.md",
    "Plans/tmp.md",
    "Plans/draft.md",
    "Plans/.dot.md",
    "hidden.md",
    "Archive/x.md",
    ".hidden/y.md",
    "Plans/alias.md",
  ])
    await assert.rejects(
      read(noteId(id, path, statSync(join(root, path), { bigint: true }))),
      /missing/,
    );
  await assert.rejects(read("../001.MD"), /invalid-input/);
  put("Plans/.gitignore", "001.MD");
  await assert.rejects(read(uid), /missing/);
  put("Plans/.gitignore", "!*.md");
  rmSync(join(root, "Plans/001.MD"));
  symlinkSync(join(root, "hidden.md"), join(root, "Plans/001.MD"));
  await assert.rejects(read(uid), /missing/);
  rmSync(join(root, "Plans/.gitignore"));
  symlinkSync(join(root, ".gitignore"), join(root, "Plans/.gitignore"));
  assert.deepEqual(await search("other"), []);
});

test("a vault lookup walks once, stops at the last selection and never inspects other bodies", async (t) => {
  const { dir, change } = fixture(t);
  const root = join(dir, "Fixture");
  mkdirSync(root);
  for (let i = 0; i < 12; i++) writeFileSync(join(root, "note" + i + ".md"), "text");
  const folder = { ...(await change("folder", { root })).folders[0], root: realpathSync(root) };
  const counts = { entries: 0, headers: 0, bodies: 0 };
  const { hits } = await markdown(
    folder,
    { action: "search", kind: "page", fragment: "note" },
    signal(),
    counts,
  );
  assert.equal(hits.length, 8);
  assert.deepEqual(counts, { entries: 12, headers: 12, bodies: 0 });
  const refs = [hits[2], hits[0], hits[2]].map(({ uid }) => ({ kind: "vault", uid }));
  const bodyCounts = { entries: 0, headers: 0, bodies: 0 };
  assert.deepEqual(
    (await markdown(folder, { action: "resolve", refs }, signal(), bodyCounts)).hits.map(
      (h) => h.uid,
    ),
    [hits[0].uid, hits[2].uid],
  );
  assert.deepEqual(bodyCounts, { entries: 3, headers: 0, bodies: 2 });
  await assert.rejects(
    markdown(folder, { action: "resolve", refs }, AbortSignal.abort(), bodyCounts),
    /abort/i,
  );
  assert.equal(bodyCounts.bodies, 2);
});

test("version 2 grants survive adding a vault and rollback requires removing it first", async (t) => {
  const { dir, vault, source, change } = fixture(t);
  const file = join(dir, "graphs.json");
  const old = await change("save", { name: "Demo", token, scope });
  const saved = JSON.parse(readFileSync(file, "utf8"));
  delete saved.folders;
  writeFileSync(file, JSON.stringify(saved));
  const migrated = openCatalog(dir, vault, source);
  assert.deepEqual(migrated.list(), old);
  const next = await migrated.manage(
    { action: "folder", root: dir, revision: old.revision },
    signal(),
  );
  const catalog = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(catalog.version, 3);
  assert.deepEqual(catalog.entries, saved.entries);
  assert.deepEqual(openCatalog(dir, vault, source).list(), next);
  await migrated.manage(
    { action: "remove", id: next.folders[0].id, revision: next.revision },
    signal(),
  );
  assert.equal(JSON.parse(readFileSync(file, "utf8")).version, 2);
  writeFileSync(file, JSON.stringify({ ...catalog, version: 4 }));
  assert.throws(() => openCatalog(dir, vault, source), /Invalid graph catalog/);
});

test("an exact title outranks more than a batch of partial matches", async (t) => {
  const { dir, change } = fixture(t);
  const root = join(dir, "Studio");
  mkdirSync(root);
  for (let i = 0; i < 48; i++) writeFileSync(join(root, "Project outline " + i + ".md"), "");
  const entries = opendirSync(root, { bufferSize: 128 });
  let path = "";
  for (let entry; (entry = entries.readSync());) path = entry.name;
  entries.closeSync();
  writeFileSync(join(root, path), "---\ntitle: Project outline\n---\n");
  const folder = { ...(await change("folder", { root })).folders[0], root: realpathSync(root) };
  const { hits } = await markdown(
    folder,
    { action: "search", kind: "page", fragment: "PROJECT OUTLINE" },
    signal(),
  );
  assert.equal(hits.length, 8);
  assert.equal(hits[0].path, path);
});

for (const count of [12, 48]) {
  test(`an exact root path outranks earlier matching titles among ${count} notes`, async (t) => {
    const { dir, change } = fixture(t);
    const root = join(dir, "Studio");
    mkdirSync(root);
    for (let i = 0; i < count; i++) writeFileSync(join(root, `outline${i}.md`), "");
    const entries = opendirSync(root, { bufferSize: 128 });
    const names: string[] = [];
    for (let entry; (entry = entries.readSync());) names.push(entry.name);
    entries.closeSync();
    const path = names.pop()!;
    const fragment = path.slice(0, -3);
    for (const name of names) writeFileSync(join(root, name), `---\ntitle: ${fragment}\n---\n`);
    const folder = { ...(await change("folder", { root })).folders[0], root: realpathSync(root) };
    const { hits } = await markdown(folder, { action: "search", kind: "page", fragment }, signal());
    assert.equal(hits.length, 8);
    assert.equal(hits[0].path, path);
  });
}

test("search cutoff returns completed batches and skips unfinished work", async (t) => {
  const { dir, change } = fixture(t);
  const root = join(dir, "Studio");
  mkdirSync(join(root, "Nested"), { recursive: true });
  for (let i = 0; i < 40; i++) writeFileSync(join(root, "Nested", `Project ${i}.md`), "");
  const folder = { ...(await change("folder", { root })).folders[0], root: realpathSync(root) };
  const counts = { entries: 0, headers: 0, bodies: 0 };
  const result = await markdown(folder, { action: "search", kind: "page", fragment: "project" },
    signal(), counts, () => counts.headers >= 32 ? 9000 : 0);
  assert.equal(result.hits.length, 8);
  assert.equal(result.incomplete, true);
  assert.equal(counts.headers, 32);
  assert.equal(counts.bodies, 0);
  const early = { entries: 0, headers: 0, bodies: 0 };
  const empty = await markdown(folder, { action: "search", kind: "page", fragment: "project" },
    signal(), early, () => early.entries >= 2 ? 9000 : 0);
  assert.deepEqual(empty, { hits: [], incomplete: true });
  assert.equal(early.headers, 0);
});

test("unreadable siblings and blocked subtrees are isolated, root policy and selected reads fail closed", async (t) => {
  const { dir, change, catalog } = fixture(t);
  const root = join(dir, "Studio");
  mkdirSync(join(root, "Broken"), { recursive: true });
  const good = join(root, "Project.md");
  writeFileSync(good, "chosen");
  writeFileSync(join(root, "Project other.md"), "unrelated", { mode: 0 });
  writeFileSync(join(root, "Broken/Project.md"), "excluded");
  mkdirSync(join(root, "Broken/.gitignore"));
  const { id } = (await change("folder", { root })).folders[0];
  const { revision } = await change("grant", { id, scope, enabled: true });
  const search = () =>
    catalog.read(
      scope,
      revision,
      { id, action: "search", kind: "page", fragment: "project" },
      signal(),
    );
  const result = await search();
  assert.equal("incomplete" in result && result.incomplete, true);
  assert.deepEqual(
    result.hits.map((h) => h.title),
    ["Project"],
  );
  const read = () =>
    catalog.read(scope, revision, { id, action: "resolve", refs: result.hits }, signal());
  assert.equal((await read()).hits[0].text, "chosen");
  chmodSync(good, 0);
  await assert.rejects(read(), { code: "EACCES" });
  chmodSync(good, 0o600);
  mkdirSync(join(root, ".gitignore"));
  await assert.rejects(search(), /Invalid policy/);
  await assert.rejects(read(), /Invalid policy/);
});

test("a replacement at the selected path is rejected before reading its body", async (t) => {
  const { dir, change } = fixture(t);
  const root = join(dir, "Studio");
  mkdirSync(root);
  const path = join(root, "Project.md");
  writeFileSync(path, "original");
  const folder = { ...(await change("folder", { root })).folders[0], root: realpathSync(root) };
  const search = () =>
    markdown(folder, { action: "search", kind: "page", fragment: "project" }, signal());
  const { hits: refs } = await search();
  assert.equal(refs[0].uid.length, 128);
  const counts = { entries: 0, headers: 0, bodies: 0 };
  const read = () => markdown(folder, { action: "resolve", refs }, signal(), counts);
  writeFileSync(path, "edited in place");
  assert.equal((await read()).hits[0].text, "edited in place");
  renameSync(path, path + ".bak");
  writeFileSync(path, "unrelated replacement");
  await assert.rejects(read(), /missing/);
  assert.equal(counts.bodies, 1);
  assert.notEqual((await search()).hits[0].uid, refs[0].uid);
});


test("qualified paths remain reachable and long frontmatter titles resolve", async (t) => {
  const { dir, change } = fixture(t);
  const root = join(dir, "Studio");
  mkdirSync(root);
  for (let i = 0; i < 40; i++) {
    const folder = join(root, `prefix${i}`, "target");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "README.md"), "");
  }
  mkdirSync(join(root, "target"));
  const text = `---\nmetadata: ${"x".repeat(18000)}\ntitle: Project outline\n---\nBody`;
  writeFileSync(join(root, "target", "README.md"), text);
  const folder = { ...(await change("folder", { root })).folders[0], root: realpathSync(root) };
  const search = (fragment: string) => markdown(folder, { action: "search", kind: "page", fragment }, signal());
  const qualified = await search("target/README");
  assert.equal(qualified.hits[0].path, "target/README.md");
  const titled = await search("Project outline");
  assert.equal(titled.hits[0].path, "target/README.md");
  const resolved = await markdown(folder, { action: "resolve", refs: [{ kind: "vault", uid: titled.hits[0].uid }] }, signal());
  assert.equal(resolved.hits[0].title, "Project outline");
  assert.equal(resolved.hits[0].text, text);
});
