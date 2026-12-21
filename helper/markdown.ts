import { createHash } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { lstat, open, opendir, realpath, type FileHandle } from "node:fs/promises";
import { basename, isAbsolute, join, parse, relative } from "node:path";
import ignore, { type Ignore } from "ignore";
import { parseDocument } from "yaml";
import { requireInput, resolutionBatch, searchFragment } from "./input.ts";
import { Failure } from "./roam.ts";

export type Folder = { root: string; id: string; name: string; scopes: string[] };
type Counts = { entries: number; headers: number; bodies: number };
const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const lower = (value: string) => value.normalize().toLowerCase();

export async function register(path: unknown, folders: Folder[]) {
  requireInput(typeof path === "string" && isAbsolute(path));
  const root = await realpath(path).catch(() => "");
  if (!root || !(await lstat(root)).isDirectory()) throw new Failure(400, "folder");
  const dir = await opendir(root).catch(() => null);
  if (!dir) throw new Failure(400, "folder");
  await dir.close();
  if (folders.some((f) => f.root === root)) throw new Failure(409, "duplicate-folder");
  const label = basename(root).normalize() || root;
  let name = label;
  for (let n = 2; folders.some((f) => f.name === name); n++) name = label + " (" + n + ")";
  return { root, name };
}

async function policy(path: string) {
  try {
    if (!(await lstat(path)).isFile()) throw new Error("Invalid policy");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw err;
  }
  const file = await open(path, flags);
  try {
    return utf8.decode(await file.readFile()).replace(/^\uFEFF/, "");
  } finally {
    await file.close();
  }
}

// Exclusion semantics reference roam-vaults/src/core/ignore.ts at ea57fe6 (MIT):
// NFC paths, Obsidian prefixes and file-only regexes, malformed filters,
// nearest matching .gitignore rules, and directory pruning. Filesystem checks
// and rejection of malformed policy files are local and intentionally stricter.
// MIT License
//
// Copyright (c) 2026 Matt Sweeney
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
async function obsidian(root: string) {
  const dir = join(root, ".obsidian");
  try {
    if (!(await lstat(dir)).isDirectory()) throw new Error("Invalid policy directory");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const config = await policy(join(dir, "app.json"));
  const list = config ? (JSON.parse(config).userIgnoreFilters ?? []) : [];
  requireInput(Array.isArray(list));
  return list.flatMap<string | RegExp>((value) => {
    if (typeof value !== "string" || !value) return [];
    const s = value.normalize();
    if (s.length <= 2 || !s.startsWith("/") || !s.endsWith("/")) return s;
    try {
      return new RegExp(s.slice(1, -1));
    } catch {
      return []; // Vaults skips malformed expressions individually.
    }
  });
}

const noteLimit = 4 * 64000;
async function readHeader(file: FileHandle, size: number, signal: AbortSignal) {
  // Probe only the opening fence (including a possible UTF-8 BOM) for plain notes.
  const buffer = Buffer.allocUnsafe(Math.min(size, noteLimit));
  let length = 0;
  let scanned = 0;
  let line = -1; // -1: outside a candidate; 0..3: leading dashes; 4: trailing CR
  while (length < buffer.length) {
    signal.throwIfAborted();
    const count = Math.min(buffer.length - length, length < 6 ? 6 - length : 512);
    const { bytesRead } = await file.read(buffer, length, count);
    if (!bytesRead) break;
    length += bytesRead;
    if (length < 6) continue;
    if (scanned === 0 && !/^\uFEFF?---/.test(buffer.toString("utf8", 0, length))) return "";
    for (; scanned < length; scanned++) {
      const byte = buffer[scanned]!;
      if (byte === 10) {
        if (line === 3 || line === 4) return buffer.toString("utf8", 0, length);
        line = 0;
      } else if (line >= 0 && line < 3 && byte === 45) line++;
      else if (line === 3 && (byte === 32 || byte === 9)) { /* trailing whitespace */ }
      else if (line === 3 && byte === 13) line = 4;
      else line = -1;
    }
  }
  return buffer.toString("utf8", 0, length);
}

function titleOf(header: string, stem: string) {
  if (!header.startsWith("---") && !header.startsWith("\uFEFF---")) return stem;
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(header);
  if (match?.index !== 0) return stem;
  // Avoid constructing a YAML document for a single, unquoted plain title.
  const simple = /^title:[ \t]+([\p{L}\p{N}][\p{L}\p{N} ._-]*)\r?\n$/u.exec(match[1]!);
  if (simple) return simple[1]!.trim().normalize();
  const doc = parseDocument(match[1]!, { schema: "failsafe", logLevel: "silent" });
  const title = doc.errors.length ? null : doc.get("title");
  return (typeof title === "string" && title.trim().normalize()) || stem;
}

const digest = (value: string) => createHash("sha256").update(value).digest("base64url");

// The first digest lets resolution skip unrelated files without opening them.
export function noteId(id: string, path: string, stat: BigIntStats) {
  const identity = digest([stat.dev, stat.ino, stat.birthtimeNs].join(":"));
  return "rv1_" + id + "_" + digest(path) + "_" + identity;
}

export async function markdown(
  folder: Folder,
  body: Record<string, unknown>,
  signal: AbortSignal,
  counts?: Counts,
  now: () => number = () => performance.now(),
) {
  const deadline = body.action === "search" ? now() + 9000 : Infinity;
  const { root, id, name } = folder;
  const wanted = new Set<string>();
  const paths = new Set<string>();
  let query = "";
  if (body.action === "search") {
    requireInput(body.kind === "page");
    query = lower(searchFragment(body.fragment).trim());
  } else {
    const prefix = "rv1_" + id + "_";
    for (const ref of resolutionBatch(body)) {
      requireInput(
        ref &&
          typeof ref === "object" &&
          "kind" in ref &&
          ref.kind === "vault" &&
          "uid" in ref &&
          typeof ref.uid === "string" &&
          ref.uid.startsWith(prefix),
      );
      const match = /^([\w-]{43})_[\w-]{43}$/.exec(ref.uid.slice(prefix.length));
      requireInput(match);
      paths.add(match[1]!);
      wanted.add(ref.uid);
    }
  }
  signal.throwIfAborted();
  if ((await realpath(root)) !== root) throw new Error("Moved vault");
  const filters = await obsidian(root);
  const rules: { offset: number; git: Ignore }[] = [];
  function excluded(path: string, directory: boolean) {
    const key = path.normalize() + (directory ? "/" : "");
    if (
      filters.some((f) => (typeof f === "string" ? key.startsWith(f) : !directory && f.test(key)))
    )
      return true;
    for (const { offset, git } of rules) {
      const result = git.test(key.slice(offset));
      if (result.ignored || result.unignored) return result.ignored;
    }
    return false;
  }

  async function inspect(path: string) {
    signal.throwIfAborted();
    const full = join(root, path);
    if (!query && (relative(root, await realpath(full)) !== path || !(await lstat(full)).isFile()))
      throw new Error("Moved note");
    const file = await open(full, flags);
    try {
      const stat = await file.stat({ bigint: true });
      if (!stat.isFile()) throw new Error("Invalid note");
      signal.throwIfAborted();
      let uid;
      let text = "",
        header;
      if (query) {
        if (counts) counts.headers++;
        header = await readHeader(file, Number(stat.size), signal);
      } else {
        uid = noteId(id, path, stat);
        if (!wanted.has(uid)) throw new Failure(404, "missing");
        if (stat.size > noteLimit) throw new Error("Note too large");
        if (counts) counts.bodies++;
        const bytes = await file.readFile({ signal });
        text = utf8.decode(bytes);
        header = text;
      }
      const stem = parse(path).name.normalize();
      const title = titleOf(header, stem);
      if (query && !lower(path.slice(0, -parse(path).ext.length)).includes(query) && !lower(title).includes(query)) return;
      return {
        graph: name,
        kind: "vault" as const,
        path,
        uid: uid ?? noteId(id, path, stat),
        title,
        text,
      };
    } finally {
      await file.close();
    }
  }
  const hits: NonNullable<Awaited<ReturnType<typeof inspect>>>[] = [];
  const batch: string[] = [];
  let exact = 0;
  let exactPath = false;
  let incomplete = false;
  async function flush() {
    const results = await Promise.allSettled(batch.splice(0).map(inspect));
    signal.throwIfAborted();
    for (const result of results) {
      if (result.status === "rejected") {
        incomplete = true;
        continue;
      }
      const hit = result.value;
      if (!hit) continue;
      if (lower(hit.path.slice(0, -parse(hit.path).ext.length)) === query) {
        hits.unshift(hit);
        exactPath = true;
        if (hits.length > 8) hits.pop();
      } else if (lower(hit.title) === query) {
        hits.splice(exact++ + Number(exactPath), 0, hit);
        if (hits.length > 8) hits.pop();
        if (exact === 8 && !query.includes("/")) break;
      } else if (hits.length < 8) hits.push(hit);
    }
  }
  let timedOut = false;
  const expired = () => {
    if (query && now() >= deadline) {
      incomplete = true;
      timedOut = true;
      return true;
    }
    return false;
  };
  const done = () => (query ? (exact >= 8 && !query.includes("/")) || timedOut : !wanted.size);
  async function walk(dir: string) {
    const full = join(root, dir);
    let policyText, entries;
    try {
      if ((await realpath(full)) !== full) throw new Error("Moved directory");
      policyText = await policy(join(full, ".gitignore"));
      entries = await opendir(full, { bufferSize: 128 });
    } catch (error) {
      signal.throwIfAborted();
      if (!dir) throw error;
      incomplete = true;
      return; // Never enter a subtree without its exclusion policy.
    }
    if (policyText)
      rules.unshift({
        offset: dir ? dir.normalize().length + 1 : 0,
        git: ignore().add(policyText.normalize()),
      });
    for await (const entry of entries) {
      signal.throwIfAborted();
      if (expired()) break;
      if (counts) counts.entries++;
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const path = join(dir, entry.name);
      if (excluded(path, entry.isDirectory())) continue;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && /\.md$/i.test(path)) {
        if (query) {
          batch.push(path);
          if (batch.length === 32 && !expired()) await flush();
        } else if (paths.has(digest(path))) {
          const hit = (await inspect(path))!;
          wanted.delete(hit.uid);
          hits.push(hit);
        }
      }
      if (done()) break;
    }
    if (policyText) rules.shift();
  }
  await walk("");
  if (batch.length && !expired()) await flush();
  signal.throwIfAborted();
  if (wanted.size) throw new Failure(404, "missing");
  return query && incomplete ? { hits, incomplete: true } : { hits };
}
