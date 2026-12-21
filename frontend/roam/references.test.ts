import { OrchestrationMessageContext } from "@t3tools/contracts";
import { projectComposerContextForProvider } from "@t3tools/shared/composerContextReferences";
import * as Schema from "effect/Schema";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { splitPromptIntoComposerSegments } from "../composer-editor-mentions";
import { fits, prepare, applyCatalog, currentChoice, search, sessionFor } from "./client";
import { vaultNote } from "./vaultTestFixtures";
import * as transport from "./transport";
import { linkFor, readSnapshot, references, snapshot, triggerAt, type RoamHit } from "./references";

const decodeContext = Schema.decodeUnknownSync(OrchestrationMessageContext);
const demo: RoamHit = {
  graph: "Demo",
  kind: "block",
  uid: "TEST-0001",
  title: "Venue notes",
  text: "Confirm by Friday.",
};
const other: RoamHit = { ...demo, graph: "Other", text: "Confirm by Monday." };
const page: RoamHit = { graph: "Demo", kind: "page", uid: "DEMO-PG01", title: "Page A", text: "" };
const scope = JSON.stringify(["local", "project"]);
const read = vi.spyOn(transport, "read");
const manage = vi.spyOn(transport, "manage");
vi.stubGlobal("window", { desktopBridge: { getLocalEnvironmentEnabled: () => true } });
const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => storage.get(k),
  setItem: (k: string, v: string) => storage.set(k, v),
});
function configure(names: string[]) {
  const data = {
    graphs: names.map((name) => ({ name, id: "legacy-" + name, scopes: [scope], checked: 1 })),
    revision: 1,
    cleanup: 0,
  };
  vi.mocked(manage).mockResolvedValue(data);
  applyCatalog(data);
}
afterEach(() => {
  configure([]);
  vi.resetAllMocks();
});
it("enables unseen local projects and respects exclusions when composing and sending", async () => {
  const future = JSON.stringify(["local", "future"]);
  const excluded: string[] = [];
  const graph = {
    name: "Demo",
    id: "legacy-Demo",
    checked: 1,
    scopes: [],
    allProjects: { environment: "local", excluded },
  };
  const data = { graphs: [graph], revision: 1, cleanup: 0 };
  applyCatalog(data);
  const session = sessionFor(future)!;
  expect(session.graphs).toEqual([{ name: "Demo", id: "legacy-Demo" }]);
  expect(sessionFor(future)).toBe(session);
  expect(sessionFor(JSON.stringify(["remote", "project"]))).toBeNull();
  expect(sessionFor(JSON.stringify(["local", null]))).toBeNull();
  vi.mocked(read).mockResolvedValue({ hits: [demo] });
  vi.mocked(manage).mockResolvedValue(data);
  expect((await prepare(future, "((TEST-0001))", "codex", true))?.records).toHaveLength(1);
  excluded.push(future);
  applyCatalog({ ...data, revision: 2 });
  expect(sessionFor(future)).toBeNull();
  expect(sessionFor(scope)?.graphs).toHaveLength(1);
  expect(() => prepare(future, linkFor(demo), "codex", true)).toThrow();
  await expect(search(session, "block", "test", AbortSignal.timeout(1000))).rejects.toThrow();
});
it("supports multiword triggers and leaves escaped, closed and fenced syntax alone", () => {
  for (const [text, kind, query] of [
    ["Ask [[Pag", "roam-page", "Pag"],
    ["((confirm the ven", "roam-block", "confirm the ven"],
  ] as const) {
    expect(triggerAt(text, text.length)).toMatchObject({
      kind,
      query,
      rangeStart: text.length - query.length - 2,
      rangeEnd: text.length,
    });
  }
  for (const text of [
    "[[Page A]]",
    "\\((not",
    "{{embed: ((not",
    "~~~\n((not",
    "[alias](((TEST-0001)))",
    "/help",
    "@path",
  ])
    expect(triggerAt(text, text.length)).toBeNull();
});
it("skips literal examples, links, aliases and embeds while keeping ordinary sources", () => {
  const text =
    "[[Page A]] [see](((TEST-0001))) {{embed: ((TEST-0001))}} \\((TEST-0001)) \x60((TEST-0001))\x60 ((TEST-0001))\n~~~\n((TEST-0001))\n~~~";
  expect(references(text).map((r) => r.source)).toEqual(["[[Page A]]", "((TEST-0001))"]);
});
it("persists a second graph selection as a single native editor chip", () => {
  const selected = linkFor(other);
  expect(selected).not.toContain(other.text);
  expect(
    splitPromptIntoComposerSegments(selected).filter((s) => s.type === "context-reference"),
  ).toHaveLength(1);
  expect(references(JSON.parse(JSON.stringify(selected)))).toMatchObject([
    { graph: "Other", uid: other.uid },
  ]);
  expect(references(linkFor({ ...other, uid: "custom-1" }))[0]?.uid).toBe("custom-1");

  const chip = linkFor(note);
  expect(() => references(chip.replace("rv1_", "bad_"))).toThrow();
  const pathOnly = note.uid.slice(0, -44);
  expect(() => references(chip.replace(note.uid, pathOnly))).toThrow();
  expect(() => linkFor({ ...note, uid: pathOnly })).toThrow();
});
it("round trips provider input and rendered history, deduplicating by graph and UID", () => {
  const text = "What? ((TEST-0001)) and " + linkFor(other) + " plus [[Page A]] and ((TEST-0001))";
  const output = snapshot(
    text,
    references(text).map((r) => ({ ...r, graph: r.graph ?? "Demo" })),
    [demo, other, page],
  );
  const context = decodeContext(
    JSON.parse(JSON.stringify({ version: 1, records: output.records })),
  );
  expect(context.records.map(readSnapshot)).toEqual([demo, other, page]);
  const projected = projectComposerContextForProvider({
    text: output.text,
    records: context.records,
  });
  expect(projected.split(demo.text)).toHaveLength(2);
  expect(projected.split(other.text)).toHaveLength(2);
  expect(output.text).not.toContain(other.text);
  expect(references(output.text)).toHaveLength(4);
  expect(fits(output.text, context.records)).toBe(true);
  expect(fits("a".repeat(120001), context.records)).toBe(false);

  const chip = linkFor(note);
  const vault = snapshot(chip, references(chip), [note, demo]);
  const restored = decodeContext(
    JSON.parse(JSON.stringify({ version: 1, records: vault.records })),
  );
  expect(restored.records.map(readSnapshot)).toEqual([note]);
  const prompt = projectComposerContextForProvider({ text: vault.text, records: restored.records });
  expect(prompt).toContain(note.graph);
  expect(prompt).toContain(note.path);
  expect(prompt).toContain(JSON.stringify(note.text));
  expect(prompt).not.toContain(demo.text);
  const unsupported = decodeContext({ version: 1, records: [{ ...vault.records[0], version: 2 }] });
  expect(unsupported.records).toEqual([]);
  expect(() => snapshot(chip, references(chip), [{ ...note, text: '"'.repeat(32000) }])).toThrow(
    "Roam block too large",
  );
});
it("blocks unavailable sources and a disabled graph without falling back", async () => {
  expect(() => prepare(scope, linkFor(other), "codex", true)).toThrow();
  expect(prepare(scope, "((TEST-0001))", "codex", true)).toBeNull();
  configure(["Demo"]);
  expect(() => prepare(scope, linkFor(demo), "other", true)).toThrow();
  expect(() => prepare(scope, linkFor(demo), "codex", false)).toThrow();
  expect(() => prepare("other-project", linkFor(other), "codex", true)).toThrow();
  await expect(prepare(scope, linkFor(other), "claudeAgent", true)).rejects.toThrow();
  expect(() => snapshot(linkFor(other), references(linkFor(other)), [demo])).toThrow();
});
it("refreshes on resend, leaves queued data immutable and discards late results on disconnect", async () => {
  configure(["Demo"]);
  let text = "original";
  const fetcher = vi.mocked(read).mockImplementation(async () => ({ hits: [{ ...demo, text }] }));
  const input = "((TEST-0001)) and ((TEST-0001))";
  const first = await prepare(scope, input, "codex", true);
  expect(fetcher).toHaveBeenCalledTimes(1);
  text = "updated";
  const next = await prepare(scope, first!.text, "claudeAgent", true);
  expect(readSnapshot(first!.records[0])?.text).toBe("original");
  expect(readSnapshot(next!.records[0])?.text).toBe("updated");
  const pending = prepare(scope, input, "codex", true);
  configure([]);
  await expect(pending).rejects.toThrow();
});
it.each(["collision", "incomplete"])(
  "asks just once for repeated pasted references with %s",
  async (mode) => {
    configure(["Other", "Demo"]);
    vi.mocked(read).mockImplementation(async (_, body) => {
      const { id, refs } = JSON.parse(JSON.stringify(body));
      expect(refs).toHaveLength(1);
      if (id === "legacy-Demo" && mode === "incomplete") throw new Error("offline");
      return { hits: [id === "legacy-Demo" ? demo : other] };
    });
    const pending = prepare(scope, "((TEST-0001)) and ((TEST-0001))", "codex", true);
    await vi.waitFor(() => expect(currentChoice()).not.toBeNull());
    const choice = currentChoice()!;
    expect(choice.failed).toEqual(mode === "collision" ? [] : ["Demo"]);
    choice.finish(choice.matches.find((h) => h.graph === "Other"));
    const result = await pending;
    expect(result?.records.map(readSnapshot)).toEqual([other]);
    expect(read).toHaveBeenCalledTimes(2);
  },
);
it("merges by rank despite delayed results and reports unavailable graphs", async () => {
  configure(["Other", "Demo", "Offline"]);
  const fast = Promise.withResolvers<void>();
  vi.mocked(read).mockImplementation(async (_, body) => {
    const { id } = JSON.parse(JSON.stringify(body));
    if (id === "legacy-Offline") throw new Error();
    if (id === "legacy-Demo") await fast.promise;
    else fast.resolve();
    const h = id === "legacy-Demo" ? demo : other;
    return { hits: [h, { ...h, uid: "TEST-0002" }] };
  });
  const result = await search(sessionFor(scope)!, "block", "test", AbortSignal.timeout(1000));
  expect(result.hits.map((h) => h.graph)).toEqual(["Demo", "Other", "Demo", "Other"]);
  expect(result.failed).toEqual(["Offline"]);
});
it("does not rebind an old chip when another connection uses the same graph name", async () => {
  applyCatalog({
    revision: 2,
    cleanup: 0,
    graphs: [{ name: "Demo", id: "different", scopes: [scope], checked: 1 }],
  });
  await expect(prepare(scope, linkFor(demo), "codex", true)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});

const note = {
  ...vaultNote("# Plan\n[[Hidden]]"),
  path: "Planning/001.md",
  title: "Project [[outline]] ((TEST-0001))",
};
const folder = { name: note.graph, id: note.graphId, scopes: [scope] };
const cloud = {
  id: "cloud",
  name: "Demo",
  scopes: [],
  checked: 1,
  connection: "cloud" as const,
  allProjects: { environment: "local", excluded: [] },
};
const mixed = { revision: 5, cleanup: 0, graphs: [cloud], folders: [folder] };

it("restores vault chips by ID, deduplicates reads and never falls back to graphs", async () => {
  applyCatalog({ ...mixed, graphs: [] });
  const chip = JSON.parse(JSON.stringify(linkFor(note)));
  expect(chip).toContain("Studio · Planning/001.md");
  expect(linkFor({ ...note, path: "Other.md" })).toContain("Studio · Other.md");
  expect(chip).not.toContain(note.text);
  expect(references(chip)).toMatchObject([{ kind: "vault", uid: note.uid }]);
  expect(prepare(scope, "[[Page A]] ((TEST-0001))", "codex", true)).toBeNull();
  expect(triggerAt("((ab", 4, false)).toBeNull();
  vi.mocked(read).mockResolvedValue({ hits: [note] });
  const result = await prepare(scope, chip + " [[Page A]] " + chip, "codex", true);
  expect(result?.text).toContain("[[Page A]]");
  expect(result?.records.map(readSnapshot)).toEqual([note]);
  const request = { id: folder.id, action: "resolve", refs: [{ kind: "vault", uid: note.uid }] };
  expect(read).toHaveBeenCalledExactlyOnceWith(expect.anything(), request, undefined);

  applyCatalog(mixed);
  vi.mocked(read)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ hits: [note] });
  await expect(prepare(scope, chip, "codex", true)).rejects.toThrow();
  expect((await prepare(scope, chip, "claudeAgent", true))?.records.map(readSnapshot)).toEqual([
    note,
  ]);
  applyCatalog({ ...mixed, folders: [] });
  await expect(prepare(scope, chip, "codex", true)).rejects.toThrow();
  expect(read.mock.calls.map(([, body]) => body)).toEqual([request, request, request]);
});

it("limits page suggestions to local sources but resolves bare titles across enabled graphs", async () => {
  const data = {
    ...mixed,
    graphs: [
      cloud,
      { id: "desktop", name: "Local", scopes: [scope], checked: 1, connection: "desktop" as const },
      { id: "unknown", name: "Legacy", scopes: [scope], checked: 1 },
    ],
  };
  applyCatalog(data);
  vi.mocked(manage).mockResolvedValue(data);
  const suggestion = vaultNote();
  vi.mocked(read).mockImplementation(async (_, body) => {
    const { id, action, fragment } = JSON.parse(JSON.stringify(body));
    if (action === "resolve") return { hits: id === "cloud" ? [page] : [] };
    if (id === "unknown") throw new Error("offline");
    if (id === folder.id && fragment === "proj") return { hits: [suggestion], incomplete: true };
    return { hits: [] };
  });
  const session = sessionFor(scope)!;
  const signal = AbortSignal.timeout(4000);
  const local = await search(session, "page", "proj", signal);
  expect(local.hits).toEqual([suggestion]);
  expect(local.incomplete).toEqual(["Studio"]);
  const requests = () => read.mock.calls.map(([, body]) => body);
  const localRequests = (fragment: string) =>
    ["desktop", folder.id].map((id) => ({
      id,
      action: "search",
      kind: "page",
      fragment,
      onlineOnly: false,
    }));
  expect(requests()).toEqual(localRequests("proj"));
  read.mockClear();
  expect((await search(session, "page", "proj", signal, undefined, true)).failed).toEqual([
    "Legacy",
  ]);
  expect(requests()).toMatchObject([
    { id: "cloud", fragment: "proj", onlineOnly: true },
    { id: "unknown", fragment: "proj", onlineOnly: true },
  ]);
  read.mockClear();
  expect((await search(session, "page", "proj2", signal)).hits).toEqual([]);
  expect(requests()).toEqual(localRequests("proj2"));
  read.mockClear();
  await prepare(scope, "[[Page A]]", "codex", true);
  expect(requests()).toEqual(
    ["cloud", "unknown", "desktop"].map((id) => ({
      id,
      action: "resolve",
      refs: [{ kind: "page", title: "Page A" }],
    })),
  );
});
