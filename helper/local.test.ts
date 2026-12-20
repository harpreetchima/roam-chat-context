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
            { uid: scope === "pages" ? "page01" : "block01" },
            { uid: "invalid uid" },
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
    if (result.length) result.push(result[0], ["unrelated", "Do not return", "Unrelated"]);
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
  await assert.rejects(search, /desktop-config/);
  assert.equal(calls, 1);
  assert.throws(() => parseToken("roam-graph-local-token-"), /token-format/);
  assert.throws(() => parseToken("Bearer Bearer " + token), /token-format/);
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
    } else if (requests.length === 4) {
      res.end("invalid response");
    } else if (requests.length === 5) {
      res.writeHead(403).end("x".repeat(20000));
    } else if (requests.length === 6) {
      res.writeHead(200).write("incomplete");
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
  const graph = connectGraph("Demo", token, undefined, file);
  const search = () => graph.search("page", "test", signal);
  await assert.rejects(search, { message: "redirect" });
  await assert.rejects(search, { message: "desktop-token" });
  await assert.rejects(search, { message: "desktop-unavailable" });
  await assert.rejects(search(), { message: "desktop-unavailable" });
  await assert.rejects(search(), { message: "malformed" });
  await assert.rejects(graph.search("page", "test", AbortSignal.timeout(200)), {
    message: "desktop-unavailable",
  });
  assert.deepEqual(await search(), []);
  assert.deepEqual(requests, Array(7).fill("/api/Demo"));
  for (const config of ["{", '{"port":0}', '{"port":65536}', '{"port":12.3}', "{}"]) {
    writeFileSync(file, config);
    await assert.rejects(search(), { message: "desktop-config" });
  }
  assert.equal(requests.length, 7);
});

test("Desktop credentials bypass environment proxies even without NO_PROXY", async (t) => {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const dir = mkdtempSync(join(tmpdir(), "rcc-proxy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "port.json");
  const hits = [0, 0];
  async function fixture(index: number) {
    const server = createServer((req, res) => {
      hits[index]++;
      req.resume();
      res.end(JSON.stringify({ success: true, result: { results: [] } }));
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    return address.port;
  }
  writeFileSync(file, JSON.stringify({ port: await fixture(0) }));
  const proxy = "http://127.0.0.1:" + (await fixture(1));
  for (const [mode, exclude] of [
    ["0", ""],
    ["1", ""],
    ["1", "127.0.0.1"],
  ]) {
    await promisify(execFile)(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { connectGraph } from ${JSON.stringify(new URL("./roam.ts", import.meta.url).href)};
       const graph = connectGraph("Demo", "roam-graph-local-token-fixture", undefined, process.argv[1]);
       await graph.search("page", "sample", AbortSignal.timeout(3000));`,
        file,
      ],
      { env: { NODE_USE_ENV_PROXY: mode, HTTP_PROXY: proxy, NO_PROXY: exclude }, timeout: 6000 },
    );
    assert.equal(hits[1], 0);
  }
  assert.deepEqual(hits, [3, 0]);
});

test("Desktop API failures expose only safe recovery codes", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rcc-local-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [status, code, message] of [
    [400, "VERSION_MISMATCH", "desktop-version"],
    [200, "VERSION_MISMATCH", "desktop-version"],
    [401, "WRONG_GRAPH_TYPE", "desktop-token"],
    [403, "INSUFFICIENT_SCOPE", "read-scope"],
    [429, "unknown", "rate-limited"],
    [500, "unknown", "desktop-unavailable"],
  ] as const) {
    const graph = connectGraph(
      "Demo",
      token,
      async () =>
        Response.json(
          { success: false, error: { code, message: "sensitive content" } },
          { status },
        ),
      join(dir, "absent"),
    );
    await assert.rejects(graph.search("page", "xx", AbortSignal.timeout(1000)), { message });
  }
});

test("connection labels follow committed slots and leave legacy catalogs intact", async (t) => {
  const { demo } = await import("./roam.ts");
  const dir = mkdtempSync(join(tmpdir(), "rcc-label-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const keys = new Map<string, string>();
  const open = () =>
    openCatalog(
      dir,
      {
        get: async ({ slot }) => keys.get(slot)!,
        put: async ({ slot }, key) => {
          keys.set(slot, key);
        },
        clear: async ({ slot }) => {
          keys.delete(slot);
        },
      },
      () => demo("Demo"),
    );
  const signal = AbortSignal.timeout(2000);
  const catalog = open();
  const cloud = "roam-graph-token-fixture";
  const original = await catalog.manage(
    { action: "save", name: "Demo", token: cloud, environment: "local", revision: 0 },
    signal,
  );
  const { id } = original.graphs[0];
  assert.equal(original.graphs[0].connection, "cloud");
  await catalog.manage({ action: "test", id, token, revision: 1 }, signal);
  await assert.rejects(
    catalog.manage({ action: "save", id, token: "invalid", revision: 1 }, signal),
  );
  assert.deepEqual(catalog.list(), original);
  await catalog.manage(
    { action: "save", id, token: "  Bearer " + token + " ", revision: 1 },
    signal,
  );
  assert.equal(open().list().graphs[0].connection, "desktop");
  const saved = await catalog.manage({ action: "save", id, token: cloud, revision: 2 }, signal);
  assert.equal(saved.graphs[0].connection, "cloud");
  assert.deepEqual(saved.graphs[0].allProjects, original.graphs[0].allProjects);
  const file = join(dir, "graphs.json");
  const legacy = JSON.parse(readFileSync(file, "utf8"));
  delete legacy.entries[0].connection;
  writeFileSync(file, JSON.stringify(legacy));
  const old = open();
  assert.equal(old.list().graphs[0].connection, undefined);
  const tested = await old.manage({ action: "test", id, revision: 3 }, signal);
  assert.equal(tested.graphs[0].connection, "cloud");
  assert.equal(readFileSync(file, "utf8"), JSON.stringify(legacy));
});
