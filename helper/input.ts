import { Failure, validUid, type Reference } from "./roam.ts";

export function requireInput(cond: unknown): asserts cond {
  if (!cond) throw new Failure(400, "invalid-input");
}
export function reference(value: unknown): Reference {
  requireInput(value && typeof value === "object" && "kind" in value);
  const { kind } = value;
  requireInput(kind === "page" || kind === "block");
  if ("uid" in value && validUid(value.uid)) return { kind, uid: value.uid };
  requireInput(
    kind === "page" &&
      "title" in value &&
      typeof value.title === "string" &&
      value.title.trim() &&
      value.title.length <= 512 &&
      !/[\r\n]/.test(value.title),
  );
  return { kind, title: value.title };
}

export function searchFragment(value: unknown) {
  requireInput(typeof value === "string" && value.trim().length >= 2 && value.length <= 160);
  return value;
}

export function resolutionBatch(body: Record<string, unknown>): unknown[] {
  requireInput(
    body.action === "resolve" &&
      Array.isArray(body.refs) &&
      body.refs.length > 0 &&
      body.refs.length <= 50,
  );
  return body.refs;
}
