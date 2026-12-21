import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ComposerTrigger } from "../composer-logic";
import type { ComposerCommandItem } from "../components/chat/ComposerCommandMenu";
import { Button } from "../components/ui/button";

import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "../components/ui/dialog";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
import {
  currentChoice,
  scopeOf,
  interleave,
  search,
  type Suggestions,
  sessionFor,
  subscribe,
} from "./client";
import { available } from "./transport";
import { linkFor, type RoamHit, type Session } from "./references";

export function useRoamScope(environment: string, project: string | null) {
  const local = useAtomValue(localEnvironmentIdAtom);
  const scope =
    available() && project && environment === local ? scopeOf(environment, project) : "";
  const session = useSyncExternalStore(subscribe, () => sessionFor(scope));
  return { scope, session };
}

const itemId = (hit: RoamHit) =>
  "roam:" + hit.kind + ":" + (hit.graphId ?? hit.graph) + ":" + hit.uid;
type SearchResult = Suggestions & {
  first?: string | undefined;
  key: string;
  session: Session;
};
function useSearch(
  session: Session | null,
  kind: "page" | "block" | null,
  key: string,
  fragment: string,
  onlineOnly: boolean,
) {
  const [result, setResult] = useState<SearchResult | null>(null);
  if (result && (result.key !== key || result.session !== session)) setResult(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- debounce network requests and abort obsolete cursor positions
  useEffect(() => {
    if (!session || !kind || fragment.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        const receive = (value: Suggestions) => {
          if (!controller.signal.aborted)
            setResult((previous) => ({
              key,
              session,
              ...value,
              first:
                (previous?.key === key && previous.session === session
                  ? previous.first
                  : undefined) ?? (value.hits[0] ? itemId(value.hits[0]) : undefined),
            }));
        };
        void search(session, kind, fragment, controller.signal, receive, onlineOnly).then(
          receive,
          () => {
            if (!controller.signal.aborted)
              setResult({
                key,
                session,
                hits: [],
                groups: [],
                incomplete: [],
                failed: [...session.graphs, ...(session.folders ?? [])].map((g) => g.name),
              });
          },
        );
      },
      onlineOnly ? 0 : 200,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [session, kind, key, fragment, onlineOnly]);
  return result?.key === key && result.session === session ? result : null;
}

export function useRoamSuggestions(session: Session | null, trigger: ComposerTrigger | null) {
  const gt = useGT();
  const kind =
    trigger?.kind === "roam-block" ? "block" : trigger?.kind === "roam-page" ? "page" : null;
  const fragment = trigger?.query.trim() ?? "";
  const key = JSON.stringify([kind, trigger?.query, trigger?.rangeStart, trigger?.rangeEnd]);
  const mixed = kind === "page" && Boolean(session?.folders?.length);
  const [online, setOnline] = useState<{ key: string; session: Session } | null>(null);
  if (online && (online.key !== key || online.session !== session)) setOnline(null);
  const includeOnline = online?.key === key && online.session === session;
  const local = useSearch(session, kind, key, fragment, false);
  const remote = useSearch(includeOnline ? session : null, kind, key, fragment, true);
  if (!kind) return null;
  const current = local ?? remote;
  const hits =
    local && remote ? interleave([...local.groups, ...remote.groups]) : (current?.hits ?? []);
  const failed = [...(local?.failed ?? []), ...(remote?.failed ?? [])];
  const warnings = [];
  if (failed.length) warnings.push(gt`Unavailable` + " · " + failed.join(", "));
  if (local?.incomplete.length)
    warnings.push(gt`Incomplete results` + " · " + local.incomplete.join(", "));
  const items: ComposerCommandItem[] = [];
  for (const hit of hits) {
    let reference: string;
    try {
      reference = linkFor(hit);
    } catch {
      continue;
    }
    items.push({
      type: "roam",
      id: itemId(hit),
      reference,
      label: kind === "page" ? hit.title : hit.text || hit.uid,
      description:
        hit.kind === "vault"
          ? gt`Vault` + " · " + hit.graph + " · " + hit.path
          : kind === "page"
            ? hit.graph
            : hit.graph + " · " + hit.title,
    });
  }
  const onlineAction =
    mixed &&
    session &&
    fragment.length >= 2 &&
    !includeOnline &&
    session.graphs.some((g) => g.connection !== "desktop");
  if (onlineAction) {
    items.push({
      type: "roam-online",
      id: "online:" + session.revision + key,
      label: gt`Search other graphs online for` + " “" + fragment + "”",
      description: "",
    });
  }
  return {
    mixed,
    activateOnline: () => {
      if (onlineAction) {
        setOnline({ key, session });
      }
    },
    items,
    first: current?.first,
    warning: warnings.length
      ? warnings.join(" · ")
      : onlineAction && current && !current.hits.length
        ? gt`No local matches.`
        : undefined,
    isLoading: Boolean(session && fragment.length >= 2 && (!local || (includeOnline && !remote))),
    emptyState:
      !session || failed.length
        ? gt`Roam is unavailable. Check the connector.`
        : fragment.length < 2
          ? gt`Type at least two characters to search Roam.`
          : gt`No Roam results.`,
  };
}

export function RoamChoices({ scope }: { scope: string }) {
  const pending = useSyncExternalStore(subscribe, currentChoice);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- close an outstanding selection when navigating away
  useEffect(
    () => () => {
      const active = currentChoice();
      if (active?.scope === scope) active.finish();
    },
    [scope],
  );
  if (!pending || pending.scope !== scope) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) pending.finish();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Choose a Roam source</T>
          </DialogTitle>
          <DialogDescription>{pending.source}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {pending.failed.length ? (
            <p role="status">
              <T>Unavailable</T> · {pending.failed.join(", ")}
            </p>
          ) : null}
          {pending.matches.map((hit) => (
            <Button
              key={hit.graph + ":" + hit.uid}
              type="button"
              variant="outline"
              className="h-auto w-full justify-start whitespace-normal text-left"
              onClick={() => pending.finish(hit)}
            >
              <span className="min-w-0 wrap-anywhere">
                <strong>{hit.graph}</strong> · {hit.title}
                {hit.text ? (
                  <span className="text-muted-foreground line-clamp-3">
                    {hit.text.slice(0, 220)}
                  </span>
                ) : null}
              </span>
            </Button>
          ))}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={() => pending.finish()}>
            <T>Cancel</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
