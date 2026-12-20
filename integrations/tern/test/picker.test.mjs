import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = join(HERE, "..");
const FIXTURES = join(HERE, "fixtures");

async function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

async function fixture(name) {
  return JSON.parse(await readFile(join(FIXTURES, name), "utf8"));
}

async function invokeFixture(args) {
  const root = await mkdtemp(join(tmpdir(), "roam-tern-picker-"));
  const record = join(root, "record.json");
  const project = join(root, "project");
  await mkdir(project);
  try {
    const result = await run("node", [join(FIXTURES, "fake-roam-picker.mjs"), ...args], {
      cwd: project,
      env: {
        ...process.env,
        ROAM_PICKER_RECORD: record,
        ROAM_PICKER_FIXTURES: FIXTURES,
      },
    });
    return {
      result,
      record: JSON.parse(await readFile(record, "utf8")),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("passes search text as one argv value and uses the project root cwd", async () => {
  const fragment = "venue; $(touch should-not-run)";
  const { result, record } = await invokeFixture(["search", "block", fragment]);
  assert.equal(result.code, 0);
  assert.deepEqual(record.argv, ["search", "block", fragment]);
  assert.match(record.cwd, /roam-tern-picker-[^/]+\/project$/);
  assert.deepEqual((await fixture("search-block.json")).hits[0], {
    kind: "block",
    graph: "FixtureGraph",
    uid: "BLOCK-001",
    title: "Venue notes",
    text: "Confirm the venue by Friday.",
  });
});

test("passes graph and uid as separate resolve argv values", async () => {
  const { result, record } = await invokeFixture(["resolve", "page", "FixtureGraph", "PAGE-001"]);
  assert.equal(result.code, 0);
  assert.deepEqual(record.argv, ["resolve", "page", "FixtureGraph", "PAGE-001"]);
  const resolved = await fixture("resolve-page.json");
  assert.equal(resolved.hits[0].text, "");
  assert.match(resolved.copy, /FixtureGraph/);
  assert.match(resolved.copy, /PAGE-001/);
});

test("package declares the current Tern host/window halves", async () => {
  const manifest = await readFile(join(PACKAGE, "plugin.toml"), "utf8");
  const host = await readFile(join(PACKAGE, "host.luau"), "utf8");
  const window = await readFile(join(PACKAGE, "window.luau"), "utf8");
  assert.match(manifest, /id = "roam-picker"/);
  assert.match(manifest, /host = "host\.luau"/);
  assert.match(manifest, /window = "window\.luau"/);
  assert.match(manifest, /id = "picker"/);
  assert.match(window, /--path-format=absolute/);
  assert.match(host, /tern\.process\.run\(/);
  assert.match(host, /prefix == "\(\("/);
  assert.match(host, /prefix == "\[\["/);
  assert.match(host, /local kind, raw_fragment = query_mode\(state\.query, state\.kind\)/);
  assert.match(host, /\{ "roam-picker", "search", state\.kind, fragment \}/);
  assert.match(host, /\{ "roam-picker", "resolve", state\.kind, hit\.graph, hit\.uid \}/);
  assert.match(host, /cx:copy\(value\.copy\)/);
  assert.doesNotMatch(host, /io\.popen|os\.execute|tern\.pane\.write/);
});

test("Tern accepts the manifest without touching the user's plugin directory", async (t) => {
  let tern = "tern";
  try {
    const probe = await run(tern, ["--version"], { env: process.env });
    if (probe.code !== 0) throw new Error("tern failed");
  } catch {
    t.skip("tern is not on PATH");
    return;
  }

  const root = await mkdtemp(join(tmpdir(), "roam-tern-manifest-"));
  try {
    const config = join(root, "config");
    const plugin = join(config, "plugins", "roam-picker");
    await mkdir(plugin, { recursive: true });
    await Promise.all([
      cp(join(PACKAGE, "plugin.toml"), join(plugin, "plugin.toml")),
      cp(join(PACKAGE, "host.luau"), join(plugin, "host.luau")),
      cp(join(PACKAGE, "window.luau"), join(plugin, "window.luau")),
    ]);
    const result = await run(tern, ["plugin", "list", "--json"], {
      env: { ...process.env, TERN_CONFIG_DIR: config },
    });
    assert.equal(result.code, 0, result.stderr);
    const catalog = JSON.parse(result.stdout);
    assert.equal(catalog.plugins.length, 1);
    assert.equal(catalog.plugins[0].id, "roam-picker");
    assert.equal(catalog.plugins[0].status, "ready");
    assert.deepEqual(catalog.problems, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
