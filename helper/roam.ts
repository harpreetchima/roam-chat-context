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
      const rows = await post("q", { query, args: [[...targets]] }, signal);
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
      const ids = [
        ...new Set(
          matches.map((m) => (m as Record<string, unknown>)?.[":block/uid"]).filter(validUid),
        ),
      ].slice(0, 12);
      const hits = await resolve(
        ids.map((uid) => ({ kind, uid })),
        signal,
      );
      return ids.flatMap((uid) => hits.filter((h) => h.uid === uid)).slice(0, 8);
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
