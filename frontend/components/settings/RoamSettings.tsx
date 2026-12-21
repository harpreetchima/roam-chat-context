import { useAtomValue } from "@effect/atom-react";
import { useGT, T } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { PlusIcon } from "lucide-react";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { projectEnvironment } from "../../state/projects";
import { connectionKind, type Connection } from "../../roam/token";
import { applyCatalog, scopeOf } from "../../roam/client";
import { allowsProject, type ProjectAccess } from "../../roam/access";
import {
  manage,
  authorize,
  connect,
  forget,
  type Catalog,
  type GraphInfo,
  type FolderInfo,
} from "../../roam/transport";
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
  const [manual, setManual] = useState(false);
  const [fingerprint, setFingerprint] = useState("");
  const approval = useRef<AbortController | null>(null);
  const [connection, setConnection] = useState<Connection>();
  const [tested, setTested] = useState("");
  const [filter, setFilter] = useState("");
  const [includeAll, setIncludeAll] = useState(true);
  const name = useRef<HTMLInputElement>(null);
  const key = useRef<HTMLInputElement>(null);
  const code = useRef<HTMLInputElement>(null);
  const graph = data?.graphs.find((g) => editor && "id" in editor && g.id === editor.id);
  const folder = data?.folders?.find((f) => editor && "id" in editor && f.id === editor.id);
  const source = folder ?? graph;
  const filtered = projects.filter((p) => p.title.toLowerCase().includes(filter.toLowerCase()));
  const credentials = editor?.mode === "add" || editor?.mode === "replace";
  const issue = (e: unknown) => {
    switch (e instanceof Error ? e.message : "") {
      case "authorize":
        return "";
      case "manual":
      case "identity":
        return gt`Try again or use a pairing code to replace a paired profile.`;
      case "bad-code":
        return gt`Enter the one-time code. Graph tokens go in Add graph.`;
      case "expired-code":
        return gt`Invalid or expired code. Run ./roam.sh connect again.`;
      case "denied":
        return gt`Connection canceled.`;
      case "storage":
        return gt`Unable to save this profile. Check desktop storage.`;
      case "desktop-version":
        return gt`Check for updates to Roam Desktop and the connector.`;
      case "desktop-unavailable":
        return gt`Open Roam Desktop and unlock the graph on this computer.`;
      case "desktop-config":
        return gt`Check the port in ~/.roam-local-api.json.`;
      case "desktop-token":
        return gt`Check the graph name and create a Desktop token on this computer.`;
      case "read-scope":
        return gt`Search requires read access. Append-only tokens cannot search.`;
      case "token-format":
        return gt`Enter a complete graph token. Pairing codes are for connecting this device.`;
      case "stale":
        return gt`Connections changed. Reconnect and try again.`;
      case "locked":
        return gt`Unlock the keyring or check the saved key.`;
      case "rate-limited":
        return gt`Rate limited. Try again later.`;
      case "duplicate-folder":
        return gt`Vault already added.`;
      case "folder":
        return gt`Choose a readable folder.`;
      case "duplicate":
        return gt`Graph already added.`;
      case "reauthorize":
        return [
          gt`Roam rejected access. Check the graph name and key.`,
          gt`Search requires read access. Append-only tokens cannot search.`,
        ].join(" ");
      case "invalid-input":
      case "invalid-query":
        return gt`Check the graph name and API key.`;
      default:
        return credentials || data
          ? gt`Roam is unavailable. Check the connector.`
          : gt`Check the helper with ./roam.sh status, then reconnect.`;
    }
  };
  function edit(next: Editor | null) {
    if (key.current) key.current.value = "";
    setConnection(undefined);
    setEditor(next);
    setIncludeAll(true);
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
      approval.current?.abort();
    };
  }, []);
  async function run(action: string, target?: GraphInfo | FolderInfo, extra: object = {}) {
    if (busy || !local) return;
    setBusy(true);
    setError("");
    setTested("");
    try {
      if (action === "folder") {
        const root = await window.desktopBridge?.pickFolder();
        if (!root) return;
        extra = { root };
      }
      if (action === "forget") {
        await forget();
        setManual(false);
        applyCatalog({ graphs: [], revision: 0, cleanup: 0 });
        setData(null);
        edit(null);
        return;
      }
      if (action === "connect") {
        const controller = new AbortController();
        approval.current = controller;
        const result = await executeAtomQuery(
          appAtomRegistry,
          projectEnvironment.readFile({
            environmentId: local,
            input: {
              cwd: "/",
              relativePath: "~/.local/state/roam-chat-context/approval.json",
              allowMissing: true,
            },
          }),
          {
            refresh: true,
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
          },
        );
        if (result._tag !== "Success" || result.value.truncated || !result.value.contents)
          throw new Error("manual");
        await connect(result.value.contents, setFingerprint, controller.signal);
        action = "list";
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
            ...(!graph && includeAll && action === "save" ? { environment: local } : {}),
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
      if (target && (action === "save" || (action === "test" && !credentials)))
        setStatus((s) => ({ ...s, [target.id]: verified + " · " + new Date().toLocaleString() }));
      if (action === "test")
        setTested(target?.name ?? String("name" in candidate ? candidate.name : ""));
      else if (action !== "grant") edit(null);
    } catch (err) {
      if (err instanceof Error && err.message === "stale") {
        const fresh = await manage({ action: "list" }).catch(() => null);
        if (fresh) {
          update(fresh);
          if (
            target &&
            ![...fresh.graphs, ...(fresh.folders ?? [])].some((s) => s.id === target.id)
          )
            edit(null);
        }
      }
      if (action === "authorize") requestAnimationFrame(() => code.current?.focus());
      setConnection(undefined);
      setTested("");
      if (key.current) key.current.value = "";
      if (action === "list" || (err instanceof Error && err.message === "identity")) {
        setData(null);
        edit(null);
      }
      if (target && action === "test" && !credentials)
        setStatus((s) => ({ ...s, [target.id]: issue(err) }));
      setError(approval.current?.signal.aborted ? "" : issue(err));
    } finally {
      approval.current = null;
      setFingerprint("");
      setBusy(false);
    }
  }
  const add = gt`Add graph`;
  const replace = gt`Replace key`;
  const remove = gt`Remove`;
  const forgetTitle = gt`Forget this device`;
  const projectTitle = gt`Project access`;
  const defaultLabel = gt`All local projects by default`;
  function projectSummary(g: ProjectAccess) {
    const all = g.allProjects?.environment === local && Boolean(local);
    const titles = projects
      .filter((p) => allowsProject(g, scopeOf(p.environmentId, p.id)) !== all)
      .map((p) => p.title)
      .join(", ");
    if (all) return titles ? gt`All local projects except` + " " + titles : gt`All local projects`;
    return titles || gt`No projects selected`;
  }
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
                title={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {g.name}
                    <span className="text-muted-foreground rounded border px-1.5 text-xs font-normal">
                      {g.connection === "desktop"
                        ? gt`Desktop`
                        : g.connection === "cloud"
                          ? gt`Cloud`
                          : gt`Test connection to identify`}
                    </span>
                  </span>
                }
                description={
                  <span>
                    {status[g.id] ?? verified + " · " + new Date(g.checked).toLocaleString()}
                    <br />
                    {projectSummary(g)}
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
            <SettingsRow
              title={gt`Markdown vaults`}
              description={gt`T3 saves cited notes on send or queue. The model receives the full Markdown, including frontmatter.`}
              control={
                <Button
                  size="xs"
                  variant="outline"
                  disabled={busy || !local}
                  onClick={() => void run("folder")}
                >
                  <PlusIcon aria-hidden />
                  <T>Choose folder</T>
                </Button>
              }
            />
            {data.folders?.map((f) => (
              <SettingsRow
                key={f.id}
                title={f.name}
                description={projectSummary(f)}
                control={
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => edit({ mode: "projects", id: f.id })}
                    >
                      {projectTitle}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => edit({ mode: "remove", id: f.id })}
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
        ) : fingerprint ? (
          <SettingsRow
            title={
              <span role="status" className="font-mono tracking-wide">
                {fingerprint}
              </span>
            }
            description={gt`Allow only if the system dialog shows the same fingerprint.`}
            control={
              <Button size="sm" variant="outline" onClick={() => approval.current?.abort()}>
                <T>Cancel</T>
              </Button>
            }
          />
        ) : !manual ? (
          <SettingsRow
            title={gt`Connect this device`}
            description={gt`Approve this profile to manage connections and search permitted graphs.`}
            control={
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy || !local} onClick={() => void run("connect")}>
                  <T>Connect this device</T>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setManual(true);
                    setError("");
                  }}
                >
                  <T>Use a pairing code instead</T>
                </Button>
              </div>
            }
          />
        ) : (
          <SettingsRow
            title={gt`One-time pairing code`}
            description={gt`Run ./roam.sh connect in the connector folder. Use the code within ten minutes. This replaces the previous profile.`}
            control={
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run("authorize");
                }}
                className="flex flex-wrap gap-2"
              >
                <Input
                  ref={code}
                  disabled={busy}
                  type="password"
                  required
                  size="sm"
                  autoComplete="off"
                  aria-label={gt`One-time pairing code`}
                />
                <Button size="sm" disabled={busy} type="submit">
                  <T>Connect Roam</T>
                </Button>
                <Button
                  size="sm"
                  type="button"
                  disabled={busy}
                  variant="ghost"
                  onClick={() => {
                    setManual(false);
                    setError("");
                  }}
                >
                  <T>Cancel</T>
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
                {source ? " · " + source.name : ""}
              </DialogTitle>
              <DialogDescription>
                {folder
                  ? editor.mode === "remove"
                    ? gt`Files and saved citations will remain.`
                    : gt`Select local projects that can read this vault.`
                  : editor.mode === "add"
                    ? gt`Use a read-only key. The default includes future local projects.`
                    : editor.mode === "replace"
                      ? gt`Use a read-only key. Project access stays the same.`
                      : editor.mode === "remove"
                        ? gt`Removes local access. Revoke the key in Roam separately.`
                        : editor.mode === "forget"
                          ? gt`Saved keys and chat history will remain.`
                          : gt`The default includes future projects. Uncheck projects to exclude them. Turn off the default to clear local access and choose projects individually.`}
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
                        onChange={() => {
                          setTested("");
                          setError("");
                        }}
                        autoComplete="off"
                        required
                        maxLength={100}
                        disabled={busy}
                        spellCheck={false}
                      />
                    </label>
                  ) : null}
                  <label className="grid gap-1.5 text-sm">
                    <T>API token</T>
                    <Input
                      ref={key}
                      onChange={(event) => {
                        setConnection(connectionKind(event.currentTarget.value));
                        setTested("");
                        setError("");
                      }}
                      type="password"
                      autoComplete="new-password"
                      required
                      maxLength={1100}
                      disabled={busy}
                      spellCheck={false}
                    />
                  </label>
                  <div className="text-muted-foreground space-y-1 text-xs">
                    <p role="status">
                      {connection === "cloud"
                        ? gt`Roam Cloud · Searches go to Roam’s servers. Roam can stay closed.`
                        : connection === "desktop"
                          ? gt`Roam Desktop · Searches stay on this computer for this graph. Keep it open and unlocked.`
                          : gt`Roam Settings → Graph → API Tokens (Cloud) or Local API Tokens (Desktop).`}
                    </p>
                    <p>
                      <T>Enabled graphs receive bare page titles when you send or queue.</T>
                    </p>
                  </div>
                  {!graph ? (
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={includeAll}
                        disabled={busy}
                        onCheckedChange={setIncludeAll}
                      />
                      {defaultLabel}
                    </label>
                  ) : null}
                  {testButton(graph)}
                </form>
              ) : null}
              {editor.mode === "projects" && source ? (
                <>
                  {graph ? (
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={Boolean(local && graph.allProjects?.environment === local)}
                        disabled={busy || !local}
                        onCheckedChange={(enabled) =>
                          void run("grant", graph, { environment: local, enabled })
                        }
                      />
                      {defaultLabel}
                    </label>
                  ) : null}
                  <Input
                    size="sm"
                    aria-label={gt`Search projects`}
                    placeholder={gt`Search projects`}
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                  />
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {filtered.map((p) => {
                      const scope = scopeOf(p.environmentId, p.id);
                      return (
                        <label className="flex items-center gap-2 py-1 text-sm" key={scope}>
                          <Checkbox
                            checked={allowsProject(source, scope)}
                            disabled={busy}
                            onCheckedChange={(enabled) =>
                              void run("grant", source, { scope, enabled })
                            }
                          />
                          <span className="min-w-0 wrap-anywhere">
                            {p.title}
                            <small className="text-muted-foreground block">{p.workspaceRoot}</small>
                          </span>
                        </label>
                      );
                    })}
                    {!projects.length ? (
                      <T>No projects selected</T>
                    ) : !filtered.length ? (
                      <T>No matching projects</T>
                    ) : null}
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
            <DialogFooter className="[--destructive:color-mix(in_srgb,var(--error)_75%,black)]">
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
                  onClick={() => void run(editor.mode, source)}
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
