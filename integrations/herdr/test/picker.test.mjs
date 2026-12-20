import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  commandError,
  parseResponse,
  preview,
  queryParts,
  resolveArgs,
  searchArgs,
} from "../mods/roam-picker/lib.js";

const fixture = async (name) =>
  readFile(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8");

test("builds argv for a search without shell interpolation", () => {
  assert.deepEqual(searchArgs("block", "  venue; $(touch nope)  "), [
    "search",
    "block",
    "venue; $(touch nope)",
  ]);
});
test("builds argv for a resolved hit", () => {
  assert.deepEqual(
    resolveArgs({ kind: "page", graph: "Demo", uid: "PAGE-0001" }),
    ["resolve", "page", "Demo", "PAGE-0001"],
  );
});

test("recognizes inline block and page prefixes", () => {
  assert.deepEqual(queryParts("  ((venue", "page"), {
    kind: "block",
    fragment: "venue",
    prefix: "((",
  });
  assert.deepEqual(queryParts("[[Venue", "block"), {
    kind: "page",
    fragment: "Venue",
    prefix: "[[",
  });
  assert.deepEqual(queryParts("Venue", "page"), {
    kind: "page",
    fragment: "Venue",
    prefix: "",
  });
});

test("parses synthetic search results", async () => {
  const response = parseResponse(await fixture("search"));
  assert.equal(response.hits.length, 2);
  assert.deepEqual(response.hits[0], {
    kind: "block",
    graph: "Demo",
    uid: "TEST-0001",
    title: "Venue notes",
    text: "Confirm the venue by Friday.",
  });
});

test("parses synthetic resolve results and copy text", async () => {
  const response = parseResponse(await fixture("resolve"), { resolve: true });
  assert.equal(response.hits[0].uid, "TEST-0001");
  assert.match(response.copy, /Page: Venue notes/);
  assert.match(response.copy, /UID: TEST-0001/);
});

test("clips previews without changing the source record", () => {
  assert.equal(preview("  one\n two\tthree  "), "one two three");
  assert.equal(preview("abcdefghij", 6), "abcde…");
});

test("rejects malformed or out-of-contract data", () => {
  assert.throws(() => searchArgs("page", "x"), /2-160/);
  assert.throws(() => resolveArgs({ kind: "block", graph: "bad graph", uid: "A" }), /graph/);
  assert.throws(() => parseResponse('{"hits":[{"kind":"block"}]}'), /invalid/);
  assert.throws(() => parseResponse('{"hits":[]}', { resolve: true }), /copy text/);
});

test("keeps helper errors concise", () => {
  assert.equal(commandError({ code: 2, stderr: "  denied\nby policy  " }), "denied by policy");
  assert.equal(commandError({ code: 2, stderr: "" }), "roam-picker failed (exit 2)");
});
