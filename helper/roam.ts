import { Agent, request } from "node:http";
import { connectionKind, normalizeToken } from "./token.ts";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export type Kind = "block" | "page";
export type Reference = { kind: Kind; uid?: string; title?: string };
export type Hit = { kind: Kind; graph: string; uid: string; title: string; text: string };
export type Graph = {
  name: string;
  search: (kind: Kind, fragment: string, signal: AbortSignal) => Promise<Hit[]>;
  resolve: (refs: Reference[], signal: AbortSignal) => Promise<Hit[]>;
};

export class Failure extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}
export const validUid = (uid: unknown): uid is string =>
  typeof uid === "string" && /^[\w-]{1,128}$/.test(uid);
export const validName = (name: string) => /^[A-Za-z0-9_-]{1,100}$/.test(name);

// Search returns candidate IDs only. Apply the same exclusion rules before
// returning any text, including containing page titles.
const visible = `(not-join [?b] [?b :block/refs ?tag]
    (or [?tag :node/title ".rm-hide"] [?tag :node/title ".rm-private"]))
  (not-join [?b] [?b :block/parents ?ancestor] [?ancestor :block/refs ?tag]
    (or [?tag :node/title ".rm-hide"] [?tag :node/title ".rm-private"]))`;
const blocks = `[:find ?uid ?title ?text :in $ [?uid ...] :where
  [?b :block/uid ?uid] [?b :block/string ?text] [?b :block/page ?p] [?p :node/title ?title]
  ${visible}]`;
const pages = (
  byTitle: boolean,
) => `[:find ?uid ?title :in $ [${byTitle ? "?title" : "?uid"} ...] :where
  [?b :block/uid ?uid] [?b :node/title ?title] ${visible}]`;

export function cloud(name: string, token: string, send: typeof fetch = fetch): Graph {
  if (!validName(name) || !token.startsWith("roam-graph-token-")) {
    throw new Failure(400, "invalid-config");
  }
  async function post(
    route: "q" | "search",
    body: object,
    signal: AbortSignal,
  ): Promise<unknown[]> {
    const path = `/api/graph/${name}/${route}`;
    let url = new URL(path, "https://api.roamresearch.com");
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await send(url, {
        method: "POST",
        redirect: "manual",
        signal,
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      });
      if ([307, 308].includes(response.status) && response.headers.has("location")) {
        await response.body?.cancel();
        const peer = new URL(response.headers.get("location")!, url);
        if (
          peer.protocol !== "https:" ||
          peer.username ||
          peer.password ||
          (peer.port !== "" && peer.port !== "3002") ||
          !/^peer-[0-9]+\.api\.roamresearch\.com$/.test(peer.hostname) ||
          peer.pathname !== path ||
          peer.search ||
          peer.hash
        )
          throw new Failure(502, "redirect");
        url = peer;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 400) throw new Failure(400, "invalid-query");
        if ([401, 403].includes(response.status)) throw new Failure(403, "reauthorize");
        if (response.status === 429) throw new Failure(429, "rate-limited");
        throw new Failure(502, "backend");
      }
      const data = (await response.json()) as { result?: unknown };
      if (!Array.isArray(data.result)) throw new Failure(502, "malformed");
      return data.result;
    }
    throw new Failure(502, "redirect");
  }

  return graphReader(name, {
    query: (query, targets, signal) => post("q", { query, args: [targets] }, signal),
    async candidates(kind, fragment, signal) {
      const matches = await post(
        "search",
        {
          "search-str": fragment,
          "search-pages": kind === "page",
          "search-blocks": kind === "block",
          "hide-code-blocks": true,
          limit: 12,
          pull: "[:block/uid]",
        },
        signal,
      );
      return matches.map((m) => (m as Record<string, unknown>)?.[":block/uid"]);
    },
  });
}

// Follow Roam Desktop's port discovery. Never accept a host or URL from the file.
async function desktopPort(file: string) {
  try {
    const { port } = JSON.parse(await readFile(file, "utf8"));
    if (Number.isInteger(port) && port >= 1 && port <= 65535) return port as number;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 3333;
  }
  throw new Failure(400, "desktop-config");
}

// Node's global fetch and HTTP agent may inherit HTTP_PROXY. This agent has
// no proxy configuration. The request never follows a Location header.
const direct = new Agent({ keepAlive: false });
type DesktopSend = (url: string, init: RequestInit) => Promise<Response>;

const localPost: DesktopSend = (url, init) =>
  new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        agent: direct,
        method: "POST",
        headers: Object.fromEntries(new Headers(init.headers)),
        signal: init.signal ?? undefined,
      },
      (res) => {
        const status = res.statusCode ?? 502;
        const chunks: Buffer[] = [];
        let size = 0;
        const limit = status === 200 ? 8 * 1024 * 1024 : 16384;
        res.on("error", reject);
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > limit) res.destroy(new Failure(502, "malformed"));
          else chunks.push(chunk);
        });
        res.on("end", () => {
          if (status < 200 || status > 599) return reject(new Failure(502, "malformed"));
          resolve(
            new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), {
              status,
            }),
          );
        });
      },
    );
    req.on("error", reject);
    req.end(init.body as string);
  });

type Envelope = { success?: boolean; error?: { code?: unknown }; result?: unknown };
function desktopError(status: number, code: unknown): Failure {
  if (status >= 300 && status < 400) return new Failure(502, "redirect");
  if (status === 429) return new Failure(429, "rate-limited");
  switch (code) {
    case "VERSION_MISMATCH":
    case "UNKNOWN_ACTION":
      return new Failure(502, "desktop-version");
    case "INSUFFICIENT_SCOPE":
      return new Failure(403, "read-scope");
    case "WRONG_GRAPH_TYPE":
    case "INVALID_TOKEN_FORMAT":
    case "TOKEN_NOT_FOUND":
    case "MISSING_TOKEN":
      return new Failure(403, "desktop-token");
    default:
      return [401, 403].includes(status)
        ? new Failure(403, "desktop-token")
        : new Failure(502, "desktop-unavailable");
  }
}

// Roam Desktop handles the open graph. Local credentials never use the hosted API.
export function connectGraph(
  name: string,
  token: string,
  send?: typeof fetch,
  portFile = join(homedir(), ".roam-local-api.json"),
): Graph {
  const kind = connectionKind(token);
  if (!validName(name) || !kind) throw new Failure(400, "invalid-config");
  token = normalizeToken(token);
  if (kind === "cloud") return cloud(name, token, send);
  // Tests can inject an isolated responder. Production always uses the direct agent.
  const post = send && send !== fetch ? send : localPost;

  async function call(action: "q" | "data.ai.search", args: unknown[], signal: AbortSignal) {
    const port = await desktopPort(portFile);
    try {
      const response = await post(`http://127.0.0.1:${port}/api/${name}`, {
        method: "POST",
        redirect: "error",
        signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ action, args, expectedApiVersion: "1.1.5" }),
      });
      const data = (await response.json().catch(() => null)) as Envelope | null;
      if (!response.ok || data?.success !== true)
        throw desktopError(response.status, data?.error?.code);
      return data.result;
    } catch (err) {
      if (err instanceof Failure) throw err;
      throw new Failure(502, "desktop-unavailable");
    }
  }

  return graphReader(name, {
    async query(query, targets, signal) {
      const rows = await call("q", [query, targets], signal);
      if (!Array.isArray(rows)) throw new Failure(502, "malformed");
      return rows;
    },
    async candidates(kind, fragment, signal) {
      const result = await call(
        "data.ai.search",
        [
          {
            query: fragment,
            scope: kind === "page" ? "pages" : "blocks",
            offset: 0,
            limit: 12,
            includePath: false,
            maxDepth: 0,
          },
        ],
        signal,
      );
      const matches = (result as { results?: unknown })?.results;
      if (!Array.isArray(matches)) throw new Failure(502, "malformed");
      // Discard raw snippets. Resolve IDs through the same visibility checks as cloud.
      return matches.map((row) => row?.uid);
    },
  });
}

type Reader = {
  query: (query: string, targets: string[], signal: AbortSignal) => Promise<unknown[]>;
  candidates: (kind: Kind, fragment: string, signal: AbortSignal) => Promise<unknown[]>;
};

function graphReader(name: string, reader: Reader): Graph {
  async function resolve(refs: Reference[], signal: AbortSignal) {
    const hits: Hit[] = [];
    for (const key of ["block", "page", "title"] as const) {
      const targets = new Set(
        refs.flatMap((r) => {
          if (key === "title") return r.kind === "page" && !r.uid && r.title ? [r.title] : [];
          return r.kind === key && r.uid ? [r.uid] : [];
        }),
      );
      if (!targets.size) continue;
      const query = key === "block" ? blocks : pages(key === "title");
      const rows = await reader.query(query, [...targets], signal);
      for (const row of rows) {
        if (!Array.isArray(row)) throw new Failure(502, "malformed");
        const [uid, title, text] = row;
        if (
          !validUid(uid) ||
          typeof title !== "string" ||
          !targets.has(key === "title" ? title : uid)
        )
          continue;
        if (key === "block" && typeof text !== "string") continue;
        hits.push({
          graph: name,
          kind: key === "block" ? "block" : "page",
          uid,
          title,
          text: key === "block" ? text : "",
        });
      }
    }
    return hits;
  }

  return {
    name,
    resolve,
    async search(kind, fragment, signal) {
      const matches = await reader.candidates(kind, fragment, signal);
      const ids = [...new Set(matches.filter(validUid))].slice(0, 12);
      const hits = await resolve(
        ids.map((uid) => ({ kind, uid })),
        signal,
      );
      return ids.flatMap((uid) => hits.find((h) => h.uid === uid) ?? []).slice(0, 8);
    },
  };
}

export function demo(name: "Demo" | "Other"): Graph {
  const records: Hit[] = [
    { kind: "page", graph: name, title: "Page A", text: "", uid: "DEMO-PG01" },
    { kind: "page", graph: name, title: "Page templates", text: "", uid: "DEMO-PG02" },
    { kind: "page", graph: name, title: "Venue notes", text: "", uid: "DEMO-PG03" },
    {
      kind: "block",
      graph: name,
      title: "Venue notes",
      uid: "TEST-0001",
      text: "Confirm the venue by " + (name === "Demo" ? "Friday." : "Monday."),
    },
    {
      kind: "block",
      graph: name,
      title: "Page A",
      uid: "TEST-0002",
      text: "The reference color is violet.",
    },
  ];
  return {
    name,
    async search(kind, q) {
      return records.filter(
        (r) =>
          r.kind === kind &&
          (kind === "page" ? r.title : r.text).toLowerCase().includes(q.toLowerCase()),
      );
    },
    async resolve(refs) {
      return records.filter((r) =>
        refs.some(
          (ref) => ref.kind === r.kind && (ref.uid ? ref.uid === r.uid : ref.title === r.title),
        ),
      );
    },
  };
}
