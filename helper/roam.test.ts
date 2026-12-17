import { test } from "node:test";
import assert from "node:assert/strict";
import { cloud } from "./roam.ts";

test("cloud search accepts only ranked IDs that pass visibility query", async () => {
  const query = 'an "example"';
  const requests: any[] = [];
  const graph = cloud("Demo", "roam-graph-token-fixture", async (url, init) => {
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    if (String(url).endsWith("/search")) {
      assert.equal(body["search-str"], query);
      assert.equal(body["search-pages"], false);
      assert.equal(body["search-blocks"], true);
      return Response.json({
        result: [
          { ":block/uid": "TEST-0002" },
          { ":block/uid": "TEST-0001" },
          { ":block/uid": "TEST-0002" },
        ],
      });
    }
    assert.deepEqual(body.args, [["TEST-0002", "TEST-0001"]]);
    assert.match(body.query, /:block\/parents/);
    assert.match(body.query, /\.rm-private/);
    assert.match(body.query, /\.rm-hide/);
    return Response.json({
      result: [
        ["TEST-0001", "Source", "Public"],
        ["UNRELATED", "Ignore", "not a match"],
      ],
    });
  });
  assert.deepEqual(await graph.search("block", query, new AbortController().signal), [
    { kind: "block", uid: "TEST-0001", title: "Source", text: "Public", graph: "Demo" },
  ]);
  assert.equal(requests.length, 2);
});

test("cloud errors and unexpected redirects never expose credentials", async () => {
  for (const [status, code] of [
    [400, "invalid-query"],
    [401, "reauthorize"],
    [429, "rate-limited"],
    [503, "backend"],
    [308, "redirect"],
  ] as const) {
    let calls = 0;
    const graph = cloud("Demo", "roam-graph-token-fixture", async (_url, init) => {
      calls++;
      assert.equal(init?.redirect, "manual");
      return new Response("sensitive error text", {
        status,
        headers: { Location: "https://untrusted.example/api/graph/Demo/q" },
      });
    });
    await assert.rejects(
      graph.resolve([{ kind: "page", title: "Page A" }], new AbortController().signal),
      { message: code },
    );
    assert.equal(calls, 1);
  }
});

test("a trusted graph redirect keeps the request body and authorization", async () => {
  const calls: string[] = [];
  const token = "roam-graph-token-fixture";
  const title = "Page A";
  const service = cloud("Demo", token, async (input, init) => {
    const url = new URL(String(input));
    const body = JSON.parse(String(init?.body));
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + token);
    assert.equal(url.pathname, "/api/graph/Demo/q");
    assert.deepEqual(body.args, [[title]]);
    assert.equal(body.query.includes(title), false);
    calls.push(url.host);
    if (calls.length === 1)
      return new Response(null, {
        status: 308,
        headers: { location: "https://peer-18.api.roamresearch.com:3002/api/graph/Demo/q" },
      });
    return Response.json({ result: [["DEMO-PG01", title]] });
  });
  const hits = await service.resolve([{ kind: "page", title }], new AbortController().signal);
  assert.deepEqual(calls, ["api.roamresearch.com", "peer-18.api.roamresearch.com:3002"]);
  assert.deepEqual(hits, [{ kind: "page", graph: "Demo", title, uid: "DEMO-PG01", text: "" }]);
});

test("reject redirects to other ports, hosts and graphs before sending credentials", async () => {
  for (const location of [
    "https://peer-18.api.roamresearch.com:3001/api/graph/Demo/q",
    "https://unexpected.api.roamresearch.com:3002/api/graph/Demo/q",
    "https://peer-18.api.roamresearch.com:3002/api/graph/Other/q",
    "http://peer-18.api.roamresearch.com:3002/api/graph/Demo/q",
  ]) {
    let calls = 0;
    const graph = cloud("Demo", "roam-graph-token-fixture", async () => {
      calls++;
      return new Response(null, { status: 308, headers: { location } });
    });
    await assert.rejects(
      graph.resolve([{ kind: "page", title: "Page A" }], new AbortController().signal),
      { message: "redirect" },
    );
    assert.equal(calls, 1);
  }
});
