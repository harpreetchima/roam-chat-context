import { createContext } from "react";
import { extendReplacementRangeForTrailingSpace, type ComposerTrigger } from "../composer-logic";
import type { ComposerCommandItem } from "../components/chat/ComposerCommandMenu";
import type { Session } from "./references";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";

// Keep snippets off the persisted draft. Only a selection, never the rest of the
// suggestion list, is available to this session's inline editor.
export const RoamDraft = createContext<Session | null>(null);
const previews = new WeakMap<Session, Map<string, string>>();
function rememberSelection(session: Session, reference: string, excerpt: string) {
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

// A stale selection must not replace text after the user changes the query.
export function selectionEdit(
  session: Session | null,
  item: Extract<ComposerCommandItem, { type: "roam" }>,
  items: readonly ComposerCommandItem[],
  shown: ComposerTrigger | null,
  current: ComposerTrigger,
  prompt: string,
) {
  if (
    !session ||
    !items.includes(item) ||
    current.kind !== shown?.kind ||
    current.rangeStart !== shown.rangeStart ||
    current.rangeEnd !== shown.rangeEnd ||
    current.query !== shown.query
  )
    return null;
  rememberSelection(session, item.reference, item.label);
  const close = current.kind === "roam-block" ? "))" : "]]";
  const end = current.rangeEnd + (prompt.startsWith(close, current.rangeEnd) ? 2 : 0);
  const text = item.reference + " ";
  const to = extendReplacementRangeForTrailingSpace(prompt, end, text);
  const from = current.rangeStart;
  return { from, to, text, options: { expectedText: prompt.slice(from, to) } };
}
