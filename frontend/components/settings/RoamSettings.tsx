import { useAtomValue } from "@effect/atom-react";
import { useGT, T } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { PlusIcon } from "lucide-react";
import { applyCatalog, scopeOf } from "../../roam/client";
import { manage, authorize, forget, type Catalog, type GraphInfo } from "../../roam/transport";
import { useProjects } from "../../state/entities";
import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogPopup,
  DialogPanel,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../ui/dialog";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

type Editor = { mode: "add" | "forget" } | { mode: "replace" | "remove" | "projects"; id: string };
export function RoamSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const local = useAtomValue(localEnvironmentIdAtom);
  const projects = useProjects()
    .filter((p) => p.environmentId === local)
    .toSorted((a, b) => a.title.localeCompare(b.title));
  const [data, setData] = useState<Catalog | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<Record<string, string>>({});
  const [tested, setTested] = useState("");
  const [filter, setFilter] = useState("");
  const name = useRef<HTMLInputElement>(null);
  const key = useRef<HTMLInputElement>(null);
  const code = useRef<HTMLInputElement>(null);
  const graph = data?.graphs.find((g) => editor && "id" in editor && g.id === editor.id);
  const credentials = editor?.mode === "add" || editor?.mode === "replace";
  const issue = (e: unknown) => {
    switch (e instanceof Error ? e.message : "") {
      case "identity":
      case "authorize":
        return gt`Authorize this desktop with a one-time code.`;
      case "stale":
        return gt`Connections changed. Reconnect and try again.`;
      case "locked":
        return gt`Unlock the keyring or check the saved key.`;
      case "rate-limited":
        return gt`Rate limited. Try again later.`;
      case "duplicate":
        return gt`Graph already added.`;
      case "reauthorize":
        return gt`Roam rejected access. Check the graph name and key.`;
      case "invalid-input":
      case "invalid-query":
        return gt`Check the graph name and API key.`;
      default:
        return gt`Roam is unavailable. Check the connector.`;
    }
  };
  function edit(next: Editor | null) {
    if (key.current) key.current.value = "";
    setEditor(next);
    setFilter("");
    setError("");
    setTested("");
  }
  function update(next: Catalog) {
    applyCatalog(next);
    setData(next);
  }
  const onLoad = useEffectEvent(update);
  const onError = useEffectEvent((error: unknown) => setError(issue(error)));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read verified device metadata on opening this settings page
  useEffect(() => {
    let alive = true;
    void manage({ action: "list" })
      .then((next) => {
        if (alive) onLoad(next);
      })
      .catch((err) => {
        if (alive) onError(err);
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  async function run(action: string, target?: GraphInfo, extra: object = {}) {
    if (busy || !local) return;
    setBusy(true);
    setError("");
    setTested("");
    try {
      if (action === "forget") {
        await forget();
        setData(null);
        edit(null);
        return;
      }
      if (action === "authorize") {
        const value = code.current!.value;
        code.current!.value = "";
        await authorize(value);
        action = "list";
      }
      const candidate = credentials
        ? {
            name: graph?.name ?? name.current?.value.trim(),
            token: key.current?.value,
          }
        : {};
      if (action !== "test" && key.current) key.current.value = "";
      const next = await manage({
        action,
        id: target?.id,
        revision: data?.revision,
        ...extra,
        ...candidate,
      });
      update(next);
      if (target && (action === "save" || action === "test"))
        setStatus((s) => ({ ...s, [target.id]: verified + " · " + new Date().toLocaleString() }));
      if (action === "test")
        setTested(target?.name ?? String("name" in candidate ? candidate.name : ""));
      else if (action !== "grant") edit(null);
    } catch (err) {
      if (key.current) key.current.value = "";
      if (action === "list" || (err instanceof Error && err.message === "identity")) {
        setData(null);
        edit(null);
      }
      if (target && action === "test" && !credentials)
        setStatus((s) => ({ ...s, [target.id]: issue(err) }));
      setError(issue(err));
    } finally {
      setBusy(false);
    }
  }
  const add = gt`Add graph`;
  const replace = gt`Replace key`;
  const remove = gt`Remove`;
  const forgetTitle = gt`Forget this device`;
  const projectTitle = gt`Project access`;
  const verified = gt`Read access verified`;
  const notice = error ? (
    <p role="alert" className="text-destructive text-sm">
      {error}
    </p>
  ) : tested ? (
    <p role="status" className="text-muted-foreground text-sm">
      {tested} · {verified}
    </p>
  ) : null;
  const testButton = (g?: GraphInfo) => (
    <Button
      type="button"
      size="xs"
      variant="outline"
      disabled={busy}
      onClick={() => void run("test", g)}
    >
      <T>Test connection</T>
    </Button>
  );
  return (
    <SettingsPageContainer>
      <SettingsSection
        {...setting("roam")}
        description={gt`Cited block text and page titles go to the model and may stay in chat history.`}
        headerAction={
          data ? (
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => edit({ mode: "add" })}
            >
              <PlusIcon aria-hidden />
              {add}
            </Button>
          ) : null
        }
      >
        {data ? (
          <>
            {!data.graphs.length ? <SettingsRow title={gt`No graphs connected`} /> : null}
            {data.graphs.map((g) => (
              <SettingsRow
                key={g.id}
                title={g.name}
                description={
                  <span>
                    {status[g.id] ?? verified + " · " + new Date(g.checked).toLocaleString()}
                    <br />
                    {projects
                      .filter((p) => g.scopes.includes(scopeOf(p.environmentId, p.id)))
                      .map((p) => p.title)
                      .join(", ") || gt`No projects selected`}
                  </span>
                }
                control={
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => edit({ mode: "projects", id: g.id })}
                    >
                      {projectTitle}
                    </Button>
                    {testButton(g)}
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => edit({ mode: "replace", id: g.id })}
                    >
                      {replace}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => edit({ mode: "remove", id: g.id })}
                    >
                      {remove}
                    </Button>
                  </div>
                }
              />
            ))}
            {data.cleanup ? (
              <SettingsRow
                title={gt`Keyring cleanup pending`}
                control={
                  <Button size="xs" disabled={busy} onClick={() => void run("cleanup")}>
                    <T>Retry</T>
                  </Button>
                }
              />
            ) : null}
          </>
        ) : busy ? (
          <SettingsRow title={gt`Connecting…`} />
        ) : (
          <SettingsRow
            title={gt`One-time pairing code`}
            description={<code>./roam.sh connect</code>}
            control={
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run("authorize");
                }}
                className="flex gap-2"
              >
                <Input
                  ref={code}
                  type="password"
                  required
                  size="sm"
                  autoComplete="off"
                  aria-label={gt`One-time pairing code`}
                />
                <Button size="sm" type="submit">
                  <T>Connect Roam</T>
                </Button>
              </form>
            }
          />
        )}
      </SettingsSection>
      {!editor ? notice : null}
      <div className="flex flex-wrap gap-2 px-3">
        <Button size="xs" variant="outline" disabled={busy} onClick={() => void run("list")}>
          <T>Reconnect</T>
        </Button>
        {data ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => edit({ mode: "forget" })}
          >
            {forgetTitle}
          </Button>
        ) : null}
        {busy ? (
          <span role="status" className="text-muted-foreground text-xs">
            <T>Connecting…</T>
          </span>
        ) : null}
      </div>
      {editor ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) edit(null);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>
                {editor.mode === "add"
                  ? add
                  : editor.mode === "forget"
                    ? forgetTitle
                    : editor.mode === "replace"
                      ? replace
                      : editor.mode === "projects"
                        ? projectTitle
                        : remove}
                {graph ? " · " + graph.name : ""}
              </DialogTitle>
              <DialogDescription>
                {credentials
                  ? gt`Use a read-only key. Choose projects after saving.`
                  : editor.mode === "remove"
                    ? gt`Removes local access. Revoke the key in Roam separately.`
                    : editor.mode === "forget"
                      ? gt`Saved keys and chat history will remain.`
                      : gt`Only selected projects can search this graph.`}
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              {credentials ? (
                <form
                  id="roam-save"
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run("save", graph);
                  }}
                >
                  {!graph ? (
                    <label className="grid gap-1.5 text-sm">
                      <T>Graph name</T>
                      <Input
                        ref={name}
                        autoComplete="off"
                        required
                        maxLength={100}
                        disabled={busy}
                        spellCheck={false}
                      />
                    </label>
                  ) : null}
                  <label className="grid gap-1.5 text-sm">
                    <T>API key</T>
                    <Input
                      ref={key}
                      type="password"
                      autoComplete="new-password"
                      required
                      maxLength={1100}
                      disabled={busy}
                      spellCheck={false}
                    />
                  </label>
                  {testButton(graph)}
                </form>
              ) : null}
              {editor.mode === "projects" && graph ? (
                <>
                  <Input
                    size="sm"
                    aria-label={gt`Search projects`}
                    placeholder={gt`Search projects`}
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                  />
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {projects
                      .filter((p) => p.title.toLowerCase().includes(filter.toLowerCase()))
                      .map((p) => {
                        const scope = scopeOf(p.environmentId, p.id);
                        return (
                          <label className="flex items-center gap-2 py-1 text-sm" key={scope}>
                            <Checkbox
                              checked={graph.scopes.includes(scope)}
                              disabled={busy}
                              onCheckedChange={(enabled) =>
                                void run("grant", graph, { scope, enabled })
                              }
                            />
                            <span className="min-w-0 wrap-anywhere">
                              {p.title}
                              <small className="text-muted-foreground block">
                                {p.workspaceRoot}
                              </small>
                            </span>
                          </label>
                        );
                      })}
                    {!projects.length ? <T>No projects selected</T> : null}
                  </div>
                </>
              ) : null}
              {busy ? (
                <p role="status">
                  <T>Connecting…</T>
                </p>
              ) : (
                notice
              )}
            </DialogPanel>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => edit(null)}>
                {editor.mode === "projects" ? gt`Done` : gt`Cancel`}
              </Button>
              {credentials ? (
                <Button type="submit" form="roam-save" disabled={busy}>
                  <T>Save</T>
                </Button>
              ) : null}
              {editor.mode === "remove" || editor.mode === "forget" ? (
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void run(editor.mode, graph)}
                >
                  {editor.mode === "remove" ? remove : forgetTitle}
                </Button>
              ) : null}
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      ) : null}
    </SettingsPageContainer>
  );
}
