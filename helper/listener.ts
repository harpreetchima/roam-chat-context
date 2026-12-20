import { createApproval, type Approve } from "./approval.ts";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { decodeProtectedHeader } from "jose";
import { atomic, type Catalog } from "./catalog.ts";
import { validScope } from "./access.ts";
import { Failure, validName, validUid } from "./roam.ts";
import { requireInput } from "./input.ts";
import { importSecret, secret, seal, open, type Identity } from "./wire.ts";

type Ticket = Identity & { scope: string; revision: number; until: number };
export async function listenV2(
  catalog: Catalog,
  dir: string,
  options: {
    port: number;
    development?: boolean;
    approve?: Approve;
    openRoam?: (uri: string, signal: AbortSignal) => Promise<void>;
    ttl?: number;
    onCode?: (value: string | null) => void;
  },
) {
  const boot = randomUUID();
  const path = join(dir, "profile.json");
  const profile = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
  let device: Identity | null = profile
    ? { id: profile.id, key: await importSecret(profile.secret) }
    : null;
  const approval = options.approve ? await createApproval(dir, boot, options.approve) : undefined;
  let generation = 0;
  let pairing: Identity | null = null;
  let expired = 0;
  let timeout: NodeJS.Timeout | undefined;
  const used = new Map<string, number>();
  const sessions = new Map<string, Ticket>();
  function clear() {
    generation++;
    approval?.cancel();
    clearTimeout(timeout);
    pairing = null;
    options.onCode?.(null);
  }
  async function issue() {
    clear();
    const attempt = generation;
    const code = secret();
    const key = await importSecret(code);
    if (attempt !== generation) return;
    pairing = { id: "enroll", key };
    expired = Date.now() + 600000;
    options.onCode?.(code);
    timeout = setTimeout(clear, 600000);
    timeout.unref();
  }
  let writing = false;
  async function run(identity: Identity, body: Record<string, unknown>, signal: AbortSignal) {
    const candidate = approval?.candidate;
    if (
      candidate &&
      candidate.identity === identity &&
      body.action === "confirm" &&
      !device &&
      !pairing
    ) {
      signal.throwIfAborted();
      atomic(path, candidate.info);
      clear();
      device = identity;
      return {};
    }
    if (identity.id === "enroll" && body.action === "enroll") {
      if (identity !== pairing || Date.now() >= expired) throw new Failure(401, "identity");
      if (writing) throw new Failure(409, "stale");
      const info = { id: randomUUID(), secret: secret() };
      const key = await importSecret(info.secret);
      signal.throwIfAborted();
      if (identity !== pairing || Date.now() >= expired) throw new Failure(401, "identity");
      if (writing) throw new Failure(409, "stale");
      atomic(path, info);
      clear();
      sessions.clear();
      device = { id: info.id, key };
      return info;
    }
    if (identity === device) {
      if (body.action === "open-roam") {
        const { graph, uid } = body;
        requireInput(typeof graph === "string" && validName(graph) && validUid(uid));
        if (!options.openRoam) throw new Failure(503, "unavailable");
        signal.throwIfAborted();
        await options.openRoam(`roam://#/app/${graph}/page/${uid}`, signal);
        return {};
      }
      if (body.action === "session") {
        const { scope } = body;
        requireInput(validScope(scope));
        const info = catalog.access(scope);
        const key = secret();
        const ticket = {
          id: randomUUID(),
          key: await importSecret(key),
          scope,
          revision: info.revision,
          until: Date.now() + (options.ttl ?? 900000),
        };
        if (identity !== device) throw new Failure(401, "device");
        for (const [id, t] of sessions)
          if (t.until <= Date.now() || t.revision !== info.revision) sessions.delete(id);
        if (sessions.size >= 256) sessions.delete(sessions.keys().next().value!);
        sessions.set(ticket.id, ticket);
        return { ...info, id: ticket.id, secret: key, until: ticket.until };
      }
      if (writing) throw new Failure(409, "stale");
      if (body.action === "forget") {
        atomic(path, null);
        sessions.clear();
        device = null;
        clear();
        return {};
      }
      writing = true;
      try {
        return await catalog.manage(body, signal);
      } finally {
        writing = false;
      }
    }
    const ticket = sessions.get(identity.id);
    if (ticket !== identity || ticket.until <= Date.now()) throw new Failure(401, "session");
    const result = await catalog.read(ticket.scope, ticket.revision, body, signal);
    if (sessions.get(identity.id) !== ticket || ticket.until <= Date.now())
      throw new Failure(401, "session");
    return result;
  }
  let port = options.port;
  const server = createServer(
    { requestTimeout: 10000, headersTimeout: 10000 },
    async (req, res) => {
      const ua = req.headers["user-agent"] ?? "";
      const native =
        req.headers.origin === undefined &&
        req.headers.referer === undefined &&
        !Object.keys(req.headers).some((h) => h.startsWith("sec-fetch-")) &&
        /\bElectron\/\d/.test(ua) &&
        /\bt3code\S*\/\d/i.test(ua);
      const origin = native ? "t3code://app" : req.headers.origin;
      const reply = (status: number, body: string = "") => {
        res.writeHead(status);
        res.end(body);
      };
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "text/plain");
      if (
        (origin !== "t3code://app" && !(options.development && origin === "t3code-dev://app")) ||
        req.headers.host !== "127.0.0.1:" + port
      )
        return reply(403);
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") return reply(204);
      if (req.method !== "POST" || req.headers["content-type"] !== "application/jose")
        return reply(405);
      if (req.url === "/v2/hello") return reply(200, boot);
      const connecting = req.url === "/v2/approve" && approval;
      if (!connecting && req.url !== "/v2/rpc") return reply(404);
      try {
        const parts: Buffer[] = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > 65536) return reply(413);
          parts.push(part);
        }
        const request = Buffer.concat(parts).toString();
        if (connecting) {
          const close = new AbortController();
          res.on("close", () => close.abort());
          const result = await connecting.request(request, close.signal, () => !device && !pairing);
          return result ? reply(200, result) : reply(409);
        }
        const { kid } = decodeProtectedHeader(request);
        if (!kid) return reply(401);
        const candidate = approval?.candidate?.identity;
        const identity =
          kid === "enroll"
            ? pairing
            : kid === device?.id
              ? device
              : kid === candidate?.id
                ? candidate
                : sessions.get(kid);
        if (!identity) return reply(401);
        const { id, data, expires } = await open(identity, "request/" + boot, request);
        for (const [nonce, exp] of used) if (exp <= Date.now() / 1000) used.delete(nonce);
        if (used.has(id) || used.size >= 10000) return reply(401);
        used.set(id, expires);
        const controller = new AbortController();
        res.on("close", () => controller.abort());
        const signal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(
            data.action === "resolve" || data.action === "search" ? 10000 : 28000,
          ),
        ]);
        let output;
        try {
          output = { result: await run(identity, data, signal) };
        } catch (err) {
          output = { error: err instanceof Failure ? err.message : "unavailable" };
        }
        return reply(200, await seal(identity, "response/" + id, output, randomUUID()));
      } catch {
        return reply(401);
      }
    },
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      port = (server.address() as { port: number }).port;
      // A second helper that cannot bind must not replace the active public key.
      try {
        approval?.publish();
        resolve();
      } catch (error) {
        server.close();
        reject(error);
      }
    });
  });
  return {
    port,
    issue,
    close: () => {
      clear();
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
