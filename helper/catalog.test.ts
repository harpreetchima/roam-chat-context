import { request } from "node:http";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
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
  const opened: string[] = [];
  const start = () =>
    listenV2(catalog, dir, {
      port: 0,
      openRoam: async (uri) => {
        opened.push(uri);
      },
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
  const link = { action: "open-roam", graph: "Demo", uid: "TEST-0001" };
  assert.ok((await rpc(read, { ...link, id })).error);
  for (const invalid of [
    { graph: "Demo/other" },
    { graph: 42 },
    { uid: "x?y" },
    { uid: "../graph" },
    { uid: "x%2Fy" },
    { uid: "" },
    { uid: ["TEST-0001"] },
    { uid: "x".repeat(129) },
  ]) {
    assert.equal((await rpc(device, { ...link, ...invalid })).error, "invalid-input");
  }
  assert.deepEqual(opened, []);
  assert.deepEqual((await rpc(device, link)).result, {});
  assert.equal((await post(replay)).status, 401);
  assert.deepEqual(opened, ["roam://#/app/Demo/page/TEST-0001"]);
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
