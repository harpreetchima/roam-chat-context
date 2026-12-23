import {
  approvalFingerprint,
  approvalRequest,
  connectorPort,
  secret,
  importSecret,
  open,
  seal,
  type Identity,
} from "./wire";
import type { Session } from "./references";
import type { ProjectAccess } from "./access";
import type { Connection } from "./token";

export interface GraphInfo extends ProjectAccess {
  connection?: Connection;
  id: string;
  name: string;
  checked: number;
}
export interface Catalog {
  revision: number;
  graphs: GraphInfo[];
  cleanup: number;
}
type Ticket = Identity & { until: number };
const tickets = new WeakMap<Session, Promise<Ticket>>();
export const available = () =>
  Boolean(typeof window !== "undefined" && window.desktopBridge?.getLocalEnvironmentEnabled());
async function profile(next?: Identity | null): Promise<Identity | undefined> {
  if (!available()) throw new Error("desktop");
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("roam-chat-context-profile", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("identity");
    request.onerror = () => reject(new Error("storage"));
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("identity", next === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("identity");
        if (next === null) store.delete("current");
        else if (next) store.put(next, "current");
        const value = store.get("current");
        tx.oncomplete = () => {
          db.close();
          resolve(value.result);
        };
        tx.onabort = () => {
          db.close();
          reject(new Error("storage"));
        };
      } catch {
        db.close();
        reject(new Error("storage"));
      }
    };
  });
}

async function post(route: string, body: string, signal: AbortSignal) {
  const response = await fetch("http://127.0.0.1:" + connectorPort + "/v2/" + route, {
    method: "POST",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/jose" },
    body,
    signal,
  });
  if (route === "approve" && [404, 409].includes(response.status)) throw new Error("manual");
  if (!response.ok) throw new Error(response.status === 401 ? "identity" : "unavailable");
  return response.text();
}

async function rpc(identity: Identity, data: object, cancel?: AbortSignal) {
  if (!available()) throw new Error("desktop");
  const limit = AbortSignal.timeout(31000);
  const signal = cancel ? AbortSignal.any([cancel, limit]) : limit;
  const boot = await post("hello", "", signal);
  if (!/^[a-f0-9-]{36}$/.test(boot)) throw new Error("identity");
  const id = secret();
  const message = await seal(identity, "request/" + boot, data, id);
  const response = await post("rpc", message, signal);
  const { data: reply } = await open(identity, "response/" + id, response);
  if (typeof reply.error === "string") throw new Error(reply.error);
  return reply.result as Record<string, unknown>;
}
async function device() {
  const stored = await profile();
  if (!stored) throw new Error("authorize");
  return stored;
}
export async function authorize(code: string) {
  const value = code.trim();
  if (!/^[\w-]{43}$/.test(value)) throw new Error("bad-code");
  const key = await importSecret(value);
  const data = await rpc({ id: "enroll", key }, { action: "enroll" }).catch((err: unknown) => {
    if (err instanceof Error && err.message === "identity") throw new Error("expired-code");
    throw err;
  });
  await profile({ id: String(data.id), key: await importSecret(String(data.secret)) });
}
// The public descriptor comes from the local desktop's file API, never
// from the HTTP peer. Only the approved window holds the response key.
export async function connect(
  descriptor: string,
  show: (fingerprint: string) => void,
  cancel: AbortSignal,
) {
  if (!available()) throw new Error("desktop");
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(65000)]);
  const boot = await post("hello", "", signal);
  const { message, identity, id } = await approvalRequest(descriptor, boot);
  show(await approvalFingerprint(message));
  const response = await post("approve", message, signal);
  const { data } = await open(identity, "response/" + id, response);
  if (data.denied) throw new Error("denied");
  const staged = { id: String(data.id), key: await importSecret(String(data.secret)) };
  signal.throwIfAborted();
  // Native approval is for an unpaired helper only. Persist before the helper
  // commits so that even a lost confirmation reply can be recovered on reload.
  await profile(staged);
  try {
    await rpc(staged, { action: "confirm" }, cancel);
  } catch (err) {
    if (cancel.aborted) throw err;
    await rpc(staged, { action: "list" });
  }
}
export async function forget() {
  await rpc(await device(), { action: "forget" });
  await profile(null);
}
async function manage(body: object) {
  return (await rpc(await device(), body)) as unknown as Catalog;
}
export async function openRoam(graph: string, uid: string) {
  await rpc(await device(), { action: "open-roam", graph, uid });
}
async function issue(s: Session): Promise<Ticket> {
  const data = await rpc(await device(), { action: "session", scope: s.scope });
  if (data.revision !== s.revision) throw new Error("stale");
  return {
    id: String(data.id),
    key: await importSecret(String(data.secret)),
    until: Number(data.until),
  };
}
async function read(s: Session, body: object, signal?: AbortSignal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let pending = tickets.get(s);
    if (!pending) {
      pending = issue(s);
      tickets.set(s, pending);
    }
    try {
      const ticket = await pending;
      if (ticket.until <= Date.now()) throw new Error("session");
      return await rpc(ticket, body, signal);
    } catch (err) {
      const invalid = err instanceof Error && ["session", "identity"].includes(err.message);
      if (tickets.get(s) === pending && (invalid || !(await pending.catch(() => null))))
        tickets.delete(s);
      if (!invalid || signal?.aborted || attempt !== 0) throw err;
    }
  }
  throw new Error("session");
}

// Only graph operations are replaceable in a synthetic desktop. Pairing and
// user-activated navigation use the real profile boundary independently.
export const graphTransport = { manage, read };
