import { createContext } from "react";
import type { Session } from "./references";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";

// Keep snippets off the persisted draft. Only a selection, never the rest of the
// suggestion list, is available to this session's inline editor.
export const RoamDraft = createContext<Session | null>(null);
const previews = new WeakMap<Session, Map<string, string>>();
export function rememberSelection(session: Session, reference: string, excerpt: string) {
  const ref = collectComposerContextReferences(reference)[0];
  if (!ref || ref.kind !== "roam-block") return;
  const snippets = previews.get(session) ?? new Map<string, string>();
  snippets.set(ref.contextId, excerpt.slice(0, 90));
  if (snippets.size > 100) snippets.delete(snippets.keys().next().value!);
  previews.set(session, snippets);
}
export function draftLabel(session: Session | null, contextId: string, fallback: string) {
  return (session && previews.get(session)?.get(contextId)) || fallback;
}
