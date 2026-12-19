import { createServer } from "node:http";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCatalog, parseToken } from "./catalog.ts";
import { connectGraph } from "./roam.ts";

const token = "roam-graph-local-token-fixture";

test("desktop tokens stay local through Test, Save, reload and both picker searches", async (t) => {
  const signal = AbortSignal.timeout(5000);
  const dir = mkdtempSync(join(tmpdir(), "rcc-local-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const portFile = join(dir, "port.json");
  writeFileSync(portFile, '{"port":45678}');
  const actions: string[] = [];
  const send = async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(url), "http://127.0.0.1:45678/api/Demo");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer " + token);
    const { action, args, expectedApiVersion } = JSON.parse(String(init?.body));
    assert.equal(expectedApiVersion, "1.1.5");
    actions.push(action);
    if (action === "data.ai.search") {
      const [{ scope, query, includePath, maxDepth }] = args;
      assert.equal(includePath, false);
      assert.equal(maxDepth, 0);
      assert.ok(["pages", "blocks"].includes(scope));
      if (!query.startsWith("t3-check-")) assert.equal(query, "sample");
      const results = query.startsWith("t3-check-")
        ? []
        : [
            { uid: scope === "pages" ? "page01" : "block01", markdown: "ignore me" },
            { uid: "private01" },
          ];
      return Response.json({ success: true, result: { results } });
    }
    assert.equal(action, "q");
    const [query, targets] = args;
    assert.match(query, /\.rm-private/);
    assert.match(query, /\.rm-hide/);
    assert.ok(Array.isArray(targets));
    const result = targets.includes("block01")
      ? [["block01", "Sample", "Visible block"]]
      : targets.includes("page01") || targets.includes("Sample")
        ? [["page01", "Sample"]]
        : [];
    return Response.json({ success: true, result });
  };
  const keys = new Map<string, string>();
  const vault = {
    get: async ({ slot }: { slot: string }) => keys.get(slot)!,
    put: async ({ slot }: { slot: string }, key: string) => {
      keys.set(slot, key);
    },
    clear: async ({ slot }: { slot: string }) => {
      keys.delete(slot);
    },
  };
  const open = () =>
    openCatalog(dir, vault, (name, key) => connectGraph(name, key, send, portFile));
  const scope = JSON.stringify(["local", "project"]);
  const catalog = open();
  const input = { name: "Demo", token, scope, revision: 0 };
  await catalog.manage({ ...input, action: "test" }, signal);
  assert.equal(keys.size, 0);
  assert.deepEqual(actions, ["q", "q", "data.ai.search"]);
  const {
    graphs: [{ id }],
    revision,
  } = await catalog.manage({ ...input, action: "save" }, signal);
  assert.equal(readFileSync(join(dir, "graphs.json"), "utf8").includes(token), false);
  const saved = open();
  for (const kind of ["page", "block"]) {
    const { hits } = await saved.read(
      scope,
      revision,
      { id, action: "search", kind, fragment: "sample" },
      signal,
    );
    assert.deepEqual(hits, [
      {
        kind,
        graph: "Demo",
        uid: kind + "01",
        title: "Sample",
        text: kind === "page" ? "" : "Visible block",
      },
    ]);
  }
  const { hits } = await saved.read(
    scope,
    revision,
    { id, action: "resolve", refs: [{ kind: "page", title: "Sample" }] },
    signal,
  );
  assert.equal(hits[0].uid, "page01");
});

test("local connection never follows redirects or falls back to the cloud", async (t) => {
  const signal = AbortSignal.timeout(5000);
  const dir = mkdtempSync(join(tmpdir(), "rcc-local-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "port.json");
  let calls = 0;
  const graph = connectGraph(
    "Demo",
    token,
    async (url, init) => {
      assert.equal(String(url), "http://127.0.0.1:3333/api/Demo");
      assert.equal(init?.redirect, "error");
      calls++;
      return Response.redirect("https://example.org", 307);
    },
    file,
  );
  const search = () => graph.search("page", "test", signal);
  await assert.rejects(search, /backend|redirect/);
  assert.equal(calls, 1);
  writeFileSync(file, '{"port":"3333@example.org"}');
  await assert.rejects(search, /invalid-config/);
  assert.equal(calls, 1);
  assert.throws(() => parseToken("roam-graph-local-token-"), /invalid-input/);
  assert.throws(() => connectGraph("../invalid", token), /invalid-config/);
});

test("desktop requests over loopback handle API failures and never follow a redirect", async (t) => {
  const signal = AbortSignal.timeout(5000);
  const dir = mkdtempSync(join(tmpdir(), "rcc-local-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "port.json");
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url!);
    req.resume();
    if (requests.length === 1) {
      res.writeHead(307, { Location: "/elsewhere" }).end();
    } else if (requests.length === 2) {
      res.writeHead(403).end("private server error");
    } else if (requests.length === 3) {
      res.end(JSON.stringify({ success: false, error: "private graph error" }));
    } else {
      res.end(JSON.stringify({ success: true, result: { results: [] } }));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  writeFileSync(file, JSON.stringify({ port: address.port }));
  const graph = connectGraph("Demo", token, fetch, file);
  const search = () => graph.search("page", "test", signal);
  await assert.rejects(search, TypeError);
  await assert.rejects(search, { message: "reauthorize" });
  await assert.rejects(search, { message: "backend" });
  assert.deepEqual(await search(), []);
  assert.deepEqual(requests, Array(4).fill("/api/Demo"));
});
