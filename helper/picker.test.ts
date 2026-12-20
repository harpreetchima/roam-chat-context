import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCatalog, type Vault } from "./catalog.ts";
import { demo, type Graph } from "./roam.ts";
import { picker } from "./roam-picker.ts";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "picker-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = join(dir, "my project");
  mkdirSync(project);
  let reads = 0;
  const vault: Vault = {
    get: async () => {
      reads++;
      return "roam-graph-token-fixture";
    },
    put: async () => {},
    clear: async () => {},
  };
  const source = (name: string): Graph => demo(name as "Demo" | "Other");
  const catalog = openCatalog(dir, vault, source);
  const save = async (name: string) =>
    catalog.manage(
      {
        action: "save",
        name,
        token: "roam-graph-token-fixture",
        revision: catalog.list().revision,
        environment: "desktop",
      },
      AbortSignal.timeout(1000),
    );
  const run = (args: string[], cwd = project, create = source) =>
    picker(args, { dir, cwd, vault, create, confirm: async () => true });
  return { dir, project, vault, catalog, run, save, reads: () => reads };
}

test("picker grants are explicit, directory-specific and independent of desktop defaults", async (t) => {
  const { run, save, reads, project, dir, vault } = fixture(t);
  await save("Demo");
  const before = reads();
  const search = ["search", "page", "ven"];
  await assert.rejects(run(search), /allow/);
  await assert.rejects(
    picker(["allow", "Demo"], { dir, cwd: project, vault, confirm: async () => false }),
    /cancelled/,
  );
  await assert.rejects(run(search), /allow/);
  assert.equal(reads(), before);
  await run(["allow", "Demo"]);
  const alias = join(dir, "alias");
  symlinkSync(project, alias);
  assert.equal((await run(["--project", alias, ...search], dir)).hits[0].title, "Venue notes");
  await assert.rejects(run(search, dir), /allow/);
  await run(["revoke", "Demo"]);
  await assert.rejects(run(search), /allow/);
});

test("picker resolves only the chosen source and only after a fresh read", async (t) => {
  const { run, save, catalog, project } = fixture(t);
  for (const graph of ["Demo", "Other"]) {
    await save(graph);
    await run(["allow", graph]);
  }
  const hits = (await run(["search", "block", "confirm"])).hits;
  assert.equal(hits.length, 2);
  const selected = await run(["resolve", "block", "Other", "TEST-0001"]);
  assert.match(selected.copy!, /Monday/);
  assert.doesNotMatch(selected.copy!, /Friday/);
  assert.match(selected.copy!, /Venue notes/);
  assert.match(selected.copy!, /Other/);
  assert.match(selected.copy!, /TEST-0001/);
  const page = await run(["resolve", "page", "Demo", "DEMO-PG03"]);
  assert.match(page.copy!, /Venue notes/);
  assert.doesNotMatch(page.copy!, /Friday/);
  await assert.rejects(run(["search", "page", "a"]), /usage/i);
  await assert.rejects(run(["resolve", "block", "Other", "missing"]), /available/);
  const { graphs, revision } = catalog.list();
  await catalog.manage({ action: "remove", id: graphs[0].id, revision }, AbortSignal.timeout(1000));
  await save("Demo");
  await assert.rejects(run(["resolve", "page", "Demo", "DEMO-PG03"]), /allow/);
  await assert.rejects(
    run(["search", "block", "confirm"], project, () => ({
      ...demo("Other"),
      async search() {
        await run(["revoke", "Other"]);
        return hits;
      },
    })),
    /changed/,
  );
});
