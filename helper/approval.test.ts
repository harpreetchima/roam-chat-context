import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, type TestContext } from "node:test";
import { listenV2 } from "./listener.ts";
import { openCatalog } from "./catalog.ts";
import { type Approve } from "./approval.ts";
import {
  approvalRequest,
  approvalFingerprint,
  importSecret,
  open,
  seal,
  secret,
  type Identity,
} from "./wire.ts";

async function fixture(t: TestContext, approve?: Approve) {
  const dir = mkdtempSync(join(tmpdir(), "rcc-approval-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const catalog = openCatalog(dir, {
    get: async () => {
      throw Error("unexpected read");
    },
    put: async () => assert.fail("unexpected write"),
    clear: async () => assert.fail("unexpected removal"),
  });
  let code: string | null = null;
  const server = await listenV2(catalog, dir, {
    port: 0,
    approve,
    onCode: (value) => {
      code = value;
    },
  });
  t.after(() => server.close());
  const post = (route: string, body = "", signal = AbortSignal.timeout(4000)) =>
    fetch("http://127.0.0.1:" + server.port + "/v2/" + route, {
      method: "POST",
      headers: { origin: "t3code://app", "Content-Type": "application/jose" },
      body,
      signal,
    });
  const boot = await (await post("hello")).text();
  const descriptor = () => readFileSync(join(dir, "approval.json"), "utf8");
  const paired = () => existsSync(join(dir, "profile.json"));
  const rpc = async (actor: Identity, action: string) => {
    const id = secret();
    const response = await post("rpc", await seal(actor, "request/" + boot, { action }, id));
    if (!response.ok) throw new Error("unauthorized");
    return (await open(actor, "response/" + id, await response.text())).data;
  };
  return { server, boot, descriptor, paired, post, rpc, dir, catalog, code: () => code };
}

test("Native approval binds one profile and commits only after proof", async (t) => {
  const entered = Promise.withResolvers<string>();
  const allow = Promise.withResolvers<boolean>();
  const { boot, descriptor, post, paired, rpc } = await fixture(t, async (fingerprint) => {
    entered.resolve(fingerprint);
    return allow.promise;
  });
  assert.equal(JSON.parse(descriptor()).key.d, undefined);
  await assert.rejects(approvalRequest(descriptor(), "wrong-boot"));
  const first = await approvalRequest(descriptor(), boot);
  const second = await approvalRequest(descriptor(), boot);
  const pending = post("approve", first.message);
  assert.equal(await entered.promise, await approvalFingerprint(first.message));
  assert.equal((await post("approve", second.message)).status, 409);
  allow.resolve(true);
  const response = await (await pending).text();
  await assert.rejects(open(second.identity, "response/" + first.id, response));
  const { data } = await open(first.identity, "response/" + first.id, response);
  const actor = { id: String(data.id), key: await importSecret(String(data.secret)) };
  assert.equal(paired(), false);
  assert.ok((await rpc(actor, "list")).error);
  assert.equal(paired(), false);
  assert.deepEqual((await rpc(actor, "confirm")).result, {});
  assert.ok(paired());
  assert.ok((await rpc(actor, "list")).result);
  assert.equal((await post("approve", second.message)).status, 409);
  await rpc(actor, "forget");
  await assert.rejects(rpc(actor, "list"));
  assert.equal((await post("approve", first.message)).status, 409);
});

test("denial and an unavailable approval capability grant no access", async (t) => {
  const legacy = await fixture(t);
  assert.equal((await legacy.post("approve")).status, 404);
  const { boot, descriptor, post, paired } = await fixture(t, async () => false);
  const attempt = await approvalRequest(descriptor(), boot);
  const body = await (await post("approve", attempt.message)).text();
  assert.equal((await open(attempt.identity, "response/" + attempt.id, body)).data.denied, true);
  assert.equal(paired(), false);
});

test("manual pairing supersedes a pending approval and rejects its late answer", async (t) => {
  const entered = Promise.withResolvers<AbortSignal>();
  const answer = Promise.withResolvers<boolean>();
  const { boot, descriptor, post, paired, server } = await fixture(t, async (_, signal) => {
    entered.resolve(signal);
    return answer.promise;
  });
  const attempt = await approvalRequest(descriptor(), boot);
  const response = post("approve", attempt.message);
  const signal = await entered.promise;
  await server.issue();
  assert.ok(signal.aborted);
  answer.resolve(true);
  assert.equal((await response).status, 409);
  assert.equal(paired(), false);
});

test("manual codes expire, supersede one another and cannot displace an active profile on failure", async (t) => {
  const { server, rpc, code } = await fixture(t);
  const issue = async () => {
    await server.issue();
    return { id: "enroll", key: await importSecret(code()!) };
  };
  const replaced = await issue();
  const current = await issue();
  await assert.rejects(rpc(replaced, "enroll"), /unauthorized/);
  const { result } = await rpc(current, "enroll");
  const device = result as { id: string; secret: string };
  const actor = { id: device.id, key: await importSecret(device.secret) };
  await assert.rejects(rpc(current, "enroll"), /unauthorized/);
  const expired = await issue();
  const start = Date.now();
  const now = t.mock.method(Date, "now", () => start + 601000);
  assert.equal((await rpc(expired, "enroll")).error, "identity");
  now.mock.restore();
  assert.ok((await rpc(actor, "list")).result);
  const replacement = await issue();
  assert.ok((await rpc(replacement, "enroll")).result);
  await assert.rejects(rpc(actor, "list"), /unauthorized/);
});

test("failed bind leaves the active descriptor intact and unconfirmed access expires", async (t) => {
  const { server, descriptor, dir, catalog, post, boot, rpc, paired } = await fixture(
    t,
    async () => true,
  );
  const initial = descriptor();
  await assert.rejects(listenV2(catalog, dir, { port: server.port, approve: async () => true }), {
    code: "EADDRINUSE",
  });
  assert.equal(descriptor(), initial);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const attempt = await approvalRequest(initial, boot);
  const body = await (await post("approve", attempt.message)).text();
  const { data } = await open(attempt.identity, "response/" + attempt.id, body);
  const actor = { id: String(data.id), key: await importSecret(String(data.secret)) };
  t.mock.timers.tick(16000);
  await assert.rejects(rpc(actor, "confirm"), /unauthorized/);
  assert.equal(paired(), false);
});
