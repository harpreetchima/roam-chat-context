import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  createContext,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from "react";
import { readThreadShell, readThreadTurnItems } from "../state/entities";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../components/ui/popover";
import { Button } from "../components/ui/button";
import { lookup, scopeOf, sessionFor, subscribe } from "./client";
import { openRoam } from "./transport";
import {
  rawFor,
  readSnapshot,
  literalReferences,
  urlFor,
  type RoamDestination,
  type RoamHit,
  type Session,
} from "./references";

export function RoamLink({
  target,
  children,
  className,
}: {
  target: RoamDestination;
  children: ReactNode;
  className?: string | undefined;
}) {
  const gt = useGT();
  const [failed, setFailed] = useState(false);
  const { graph, uid } = target;
  const href = `roam://#/app/${graph}/page/${uid}`;
  const activate = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button > 1) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.isTrusted) return;
    setFailed(false);
    void openRoam(graph, uid).catch(() => setFailed(true));
  };
  return (
    <>
      <a className={className} href={href} onClick={activate} onAuxClick={activate}>
        {children}
      </a>
      {failed ? (
        <span role="alert">
          {" "}
          {gt`Roam is unavailable. Check the connector.`}{" "}
          <a className="underline" href={urlFor(target)} target="_blank" rel="noreferrer">
            {gt`Open in browser`}
          </a>
        </span>
      ) : null}
    </>
  );
}

export function RoamInline({ hit, current = false }: { hit: RoamHit; current?: boolean }) {
  const gt = useGT();
  const [copied, setCopied] = useState("");
  const raw = rawFor(hit);
  const text = hit.kind === "block" ? hit.text || raw : raw;
  const copy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(gt`Copied`);
    } catch {
      setCopied(gt`Copy failed`);
    }
  };
  return (
    <Popover>
      <PopoverTrigger
        data-markdown-copy={raw}
        render={
          <button
            type="button"
            className="inline cursor-pointer text-left underline decoration-dotted underline-offset-2"
          />
        }
        title={hit.graph + " · " + raw}
      >
        {text}
        {current ? (
          <small className="text-muted-foreground">
            {" "}
            <T>Current in Roam</T>
          </small>
        ) : null}
      </PopoverTrigger>
      <PopoverPopup side="top" width="lg" padding="compact">
        <PopoverTitle>
          {hit.graph} · {hit.title}
        </PopoverTitle>
        <div className="my-2 max-h-56 overflow-auto whitespace-pre-wrap text-sm">{text}</div>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <code>{raw}</code>
          <Button type="button" variant="ghost" size="xs" onClick={() => void copy(raw)}>
            <T>Copy reference</T>
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => void copy(text)}>
            <T>Copy text</T>
          </Button>
          <RoamLink className="underline" target={hit}>
            <T>Open in Roam</T>
          </RoamLink>
          <span role="status">{copied}</span>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export type ReplyData = {
  saved: RoamHit[];
  live: RoamHit[];
  eligible: Set<string>;
  failed?: string[];
  retry?: () => void;
  checked?: string[];
};
export const RoamReplyContext = createContext<ReplyData | null>(null);
export function useRoamReply() {
  return use(RoamReplyContext);
}
export function RoamReply({
  thread,
  runId,
  text,
  streaming,
  children,
}: {
  thread: ScopedThreadRef | null | undefined;
  runId: string | null | undefined;
  text: string;
  streaming: boolean;
  children: ReactNode;
}) {
  const relevant = text.includes("((") || text.includes("[[");
  const scope =
    thread && relevant ? scopeOf(thread.environmentId, readThreadShell(thread)?.projectId) : "";
  const session = useSyncExternalStore(subscribe, () => sessionFor(scope));
  const [attempt, retry] = useState(0);
  const [fresh, setFresh] = useState<{
    session: Session;
    key: string;
    hits: RoamHit[];
    failed: string[];
  } | null>(null);
  const saved: RoamHit[] = [];
  if (thread && relevant && runId) {
    for (const { item } of readThreadTurnItems(thread)) {
      if (item.type !== "user_message" || item.runId !== runId) continue;
      for (const record of item.context?.records ?? []) {
        const hit = readSnapshot(record);
        if (
          hit &&
          !saved.some((h) => h.graph === hit.graph && h.uid === hit.uid && h.text === hit.text)
        )
          saved.push(hit);
      }
    }
  }
  const eligible = new Set<string>();
  if (relevant && (session || saved.length)) {
    for (const ref of literalReferences(text)) eligible.add(ref.source);
  }
  const uids = [...eligible]
    .filter((raw) => raw.startsWith("((") && !saved.some((hit) => rawFor(hit) === raw))
    .slice(0, 10)
    .map((raw) => raw.slice(2, -2));
  const key = JSON.stringify([runId, uids, attempt]);
  const lookupIds = uids.join(",");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one bounded read for a completed reply, cancelled when it leaves the timeline
  useEffect(() => {
    if (!session || streaming || !lookupIds) return;
    const controller = new AbortController();
    void lookup(
      session,
      lookupIds.split(",").map((uid) => ({ kind: "block", uid })),
      controller.signal,
    )
      .then(({ hits, failed }) => {
        if (!controller.signal.aborted) setFresh({ session, key, hits, failed });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [session, key, lookupIds, streaming]);
  const current = session && fresh?.session === session && fresh.key === key ? fresh : null;
  const live = current?.hits ?? [];
  return (
    <RoamReplyContext
      value={
        relevant
          ? {
              saved,
              live,
              eligible,
              failed: current?.failed ?? [],
              checked: current ? uids : [],
              retry: () => retry((n) => n + 1),
            }
          : null
      }
    >
      {children}
    </RoamReplyContext>
  );
}
export function replyReference(data: ReplyData, source: string) {
  if (!data.eligible.has(source)) return null;
  const saved = data.saved.filter((h) => rawFor(h) === source);
  if (saved.length > 1)
    return (
      <span>
        {source}{" "}
        {saved.map((hit) => (
          <span key={JSON.stringify([hit.graph, hit.uid, hit.text])}>
            {" "}
            {hit.graph} <RoamInline hit={hit} />
          </span>
        ))}
      </span>
    );
  if (saved[0]) return <RoamInline hit={saved[0]} />;
  const matches = data.live.filter((h) => rawFor(h) === source);
  if (matches.length === 1 && !data.failed?.length) return <RoamInline hit={matches[0]!} current />;
  if (!source.startsWith("((") || !data.checked?.includes(source.slice(2, -2))) return null;
  return <LiveChoice data={data} source={source} matches={matches} />;
}
function LiveChoice({
  data,
  source,
  matches,
}: {
  data: ReplyData;
  source: string;
  matches: RoamHit[];
}) {
  const [choice, setChoice] = useState<RoamHit | null>(null);
  if (choice && matches.includes(choice)) return <RoamInline hit={choice} current />;
  return (
    <Popover>
      <PopoverTrigger
        data-markdown-copy={source}
        render={<button type="button" className="underline decoration-dotted" />}
      >
        {source}
      </PopoverTrigger>
      <PopoverPopup padding="compact" width="lg">
        <PopoverTitle>
          <T>Current in Roam</T>
        </PopoverTitle>
        {data.failed?.length ? (
          <p className="text-xs">
            <T>Unavailable</T> · {data.failed.join(", ")}
          </p>
        ) : null}
        {matches.map((h) => (
          <Button
            key={h.graph}
            variant="ghost"
            className="w-full justify-start"
            onClick={() => setChoice(h)}
          >
            <strong>{h.graph}</strong>
            <span className="truncate">{h.text || h.title}</span>
          </Button>
        ))}
        {!matches.length ? (
          <p className="text-xs">
            <T>No Roam results.</T>
          </p>
        ) : null}
        <Button size="xs" variant="outline" onClick={data.retry}>
          <T>Retry</T>
        </Button>
      </PopoverPopup>
    </Popover>
  );
}
