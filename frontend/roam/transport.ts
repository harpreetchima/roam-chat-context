import { connectorPort, secret, importSecret, open, seal, type Identity } from "./wire";
import type { Session } from "./references";
import type { ProjectAccess } from "./access";

export interface GraphInfo extends ProjectAccess {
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
    };
  });
}

async function post(route: string, body: string, signal: AbortSignal, unauthorized = "identity") {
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
  if (!response.ok) throw new Error(response.status === 401 ? unauthorized : "unavailable");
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
  const unauthorized = identity.id === "enroll" ? "pairing" : "identity";
  const response = await post("rpc", message, signal, unauthorized);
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
  let key: CryptoKey;
  try {
    key = await importSecret(code.trim());
  } catch (err) {
    if (err instanceof Error && err.message === "Invalid device key") {
      throw new Error("pairing", { cause: err });
    }
    throw err;
  }
  const data = await rpc({ id: "enroll", key }, { action: "enroll" });
  await profile({ id: String(data.id), key: await importSecret(String(data.secret)) });
}
export async function forget() {
  await rpc(await device(), { action: "forget" });
  await profile(null);
}
export async function manage(body: object) {
  return (await rpc(await device(), body)) as unknown as Catalog;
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
export async function read(s: Session, body: object, signal?: AbortSignal) {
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
