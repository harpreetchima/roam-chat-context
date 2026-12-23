import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { readComposerDraftPrompt } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render, stubGlobal } from "../../test/render";
import { applyCatalog, scopeOf } from "~/roam/client";
import { graphTransport } from "~/roam/transport";

// Use T3’s in-memory socket driver exactly as ChatView.browser.test.tsx does.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- AppRoot binds the socket layer at import time.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const readGraph = vi.spyOn(graphTransport, "read");
const manageGraph = vi.spyOn(graphTransport, "manage");

const insertText = (text: string) => cdp().send("Input.insertText", { text });

it("Roam restores project access, selects a block in the second graph and sends only the selected context", async () => {
  const thread = threadWithHistory("roam-test", 1);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/" + ENVIRONMENT_ID + "/" + thread.id] }),
  );
  await router.load();
  using _bridge = stubGlobal("desktopBridge", {
    getLocalEnvironmentEnabled: () => true,
    getLocalEnvironmentBootstraps: () => [],
    getWindowZoomFactor: () => 1,
    onQuitShortcut: () => () => {},
    onMenuAction: () => () => {},
    onNotificationBadgeClear: () => () => {},
    onTrackpadScrollBegin: () => () => {},
    onTrackpadScrollEnd: () => () => {},
  });
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Answer 0 for " + thread.id + ".")).toBeVisible();
  const catalog = {
    revision: 1,
    cleanup: 0,
    graphs: ["Demo", "Other"].map((name) => ({
      name,
      id: "legacy-" + name,
      checked: 1,
      scopes: [],
      allProjects: { environment: ENVIRONMENT_ID, excluded: [] },
    })),
  };
  vi.mocked(manageGraph).mockResolvedValue(catalog);
  applyCatalog(catalog);
  let offline = true;
  const lookups: string[] = [];
  vi.mocked(readGraph).mockImplementation(async (_, request) => {
    const { id, action, kind, fragment, refs } = JSON.parse(JSON.stringify(request));
    const graph = id.slice(7);
    if (action === "resolve") {
      if (offline) throw new Error("offline");
      lookups.push(graph);
    }
    if (kind === "page" || refs?.[0]?.kind === "page") {
      if (fragment) expect(fragment).toBe("Pag");
      return {
        hits: [{ graph, kind: "page", uid: "DEMO-PG01", title: "Page A", text: "" }],
      };
    }
    if (fragment) expect(fragment).toBe("confirm the");
    return {
      hits: [
        {
          graph,
          kind: kind ?? "block",
          uid: "TEST-0001",
          title: "Venue notes",
          text: graph === "Demo" ? "Confirm the venue by Friday." : "Confirm the venue by Monday.",
        },
      ],
    };
  });
  try {
    const editor = page.getByTestId("composer-editor");
    await userEvent.click(editor);
    await insertText("When? ");
    expect(page.getByRole("button", { name: "Roam", exact: true }).query()).toBeNull();
    expect(readGraph).not.toHaveBeenCalled();
    await insertText("((confirm the");
    await expect.element(page.getByText("Confirm the venue by Monday.")).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await vi.waitFor(() => expect(editor.element().textContent).toContain("Monday"));
    await insertText("[[Pag");
    await expect.element(page.getByText("Page A", { exact: true }).first()).toBeVisible();
    await userEvent.keyboard("{Tab}");
    await vi.waitFor(() =>
      expect(editor.element().textContent?.replace(/\s+/g, " ")).toContain("Page A"),
    );
    const readDraft = () => readComposerDraftPrompt(scopeThreadRef(ENVIRONMENT_ID, thread.id));
    const draft = readDraft();
    expect(draft).toContain("t3-context://v1/roam-block");
    expect(draft).not.toContain("Monday");
    expect(dispatchedCommands().some((c) => c.type === "message.dispatch")).toBe(false);
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText(/Could not attach Roam sources/).first()).toBeVisible();
    expect(readDraft()).toBe(draft);
    expect(dispatchedCommands().some((c) => c.type === "message.dispatch")).toBe(false);
    offline = false;
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(dispatchedCommands().find((c) => c.type === "message.dispatch")).toMatchObject({
        context: {
          records: [
            {
              kind: "roam-block",
              payload: { graph: "Other", text: "Confirm the venue by Monday." },
            },
            { kind: "roam-page", payload: { graph: "Demo", title: "Page A", text: "" } },
          ],
        },
      }),
    );
    expect(lookups).toEqual(["Other", "Demo"]);
  } finally {
    applyCatalog({ graphs: [], revision: 2, cleanup: 0 });
    vi.mocked(readGraph).mockReset();
  }
});

it("Roam Settings tests a masked key, defaults to local projects and excludes one project", async () => {
  await page.viewport(1400, 900);
  const thread = threadWithHistory("roam-settings", 1);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/" + ENVIRONMENT_ID + "/" + thread.id] }),
  );
  await router.load();
  using _bridge = stubGlobal("desktopBridge", {
    getLocalEnvironmentEnabled: () => true,
    getLocalEnvironmentBootstraps: () => [],
    getWindowZoomFactor: () => 1,
    onQuitShortcut: () => () => {},
    onMenuAction: () => () => {},
    onNotificationBadgeClear: () => () => {},
    onTrackpadScrollBegin: () => () => {},
    onTrackpadScrollEnd: () => () => {},
  });
  const sentinel = "roam-graph-token-test-sentinel";
  const excluded: string[] = [];
  let saved = false;
  vi.mocked(manageGraph).mockImplementation(async (body) => {
    const { action, name, token, scope, enabled, environment } = JSON.parse(JSON.stringify(body));
    if (action === "save" || action === "test") {
      expect(name).toBe("Other");
      if (token !== sentinel) throw new Error("reauthorize");
      if (action === "save") {
        expect(environment).toBe(ENVIRONMENT_ID);
        saved = true;
      }
    }
    if (action === "grant" && !enabled) excluded.push(scope);
    return {
      revision: 1,
      cleanup: 0,
      graphs: saved
        ? [
            {
              name: "Other",
              id: "other",
              checked: 1,
              scopes: [],
              allProjects: { environment: ENVIRONMENT_ID, excluded },
            },
          ]
        : [],
    };
  });
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Answer 0 for " + thread.id + ".")).toBeVisible();
  await router.navigate({ to: "/settings/roam" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect.element(button("Add graph")).toBeVisible();
  const activate = async (label: string) => {
    await expect.element(button(label)).toBeEnabled();
    (button(label).element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
  };
  await activate("Add graph");
  await page.getByLabelText("Graph name").fill("Other");
  const key = page.getByLabelText("API token", { exact: true });
  await expect.element(key).toHaveAttribute("type", "password");
  await key.fill("invalid");
  await activate("Test connection");
  await expect.element(page.getByText(/Roam rejected access/)).toBeVisible();
  await expect.element(key).toHaveValue("");
  await key.fill(sentinel);
  await activate("Test connection");
  await expect.element(page.getByText(/Other · Read access verified/)).toBeVisible();
  await activate("Save");
  await expect.element(page.getByText(/All local projects/)).toBeVisible();
  expect(JSON.stringify([localStorage, sessionStorage, location.href])).not.toContain(sentinel);
  expect(excluded).toEqual([]);
  await activate("Project access");
  const grant = page.getByRole("checkbox", { name: /render/ });
  await expect.element(grant).toBeEnabled();
  await expect.element(grant).toBeChecked();
  (grant.element() as HTMLElement).focus();
  await userEvent.keyboard(" ");
  await vi.waitFor(() => expect(excluded).toEqual([scopeOf(ENVIRONMENT_ID, PROJECT_ID)]));
  await activate("Done");
  applyCatalog({ graphs: [], revision: 2, cleanup: 0 });
  vi.mocked(manageGraph).mockReset();
});

it("Roam cancels conflicting pasted sources without sending, then binds just the chosen one", async () => {
  const thread = threadWithHistory("roam-ambiguity", 1);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/" + ENVIRONMENT_ID + "/" + thread.id] }),
  );
  await router.load();
  using _bridge = stubGlobal("desktopBridge", {
    getLocalEnvironmentEnabled: () => true,
    getLocalEnvironmentBootstraps: () => [],
    getWindowZoomFactor: () => 1,
    onQuitShortcut: () => () => {},
    onMenuAction: () => () => {},
    onNotificationBadgeClear: () => () => {},
    onTrackpadScrollBegin: () => () => {},
    onTrackpadScrollEnd: () => () => {},
  });
  const catalog = {
    revision: 1,
    cleanup: 0,
    graphs: ["Demo", "Other"].map((name) => ({
      name,
      id: name,
      checked: 1,
      scopes: [scopeOf(ENVIRONMENT_ID, PROJECT_ID)],
    })),
  };
  vi.mocked(manageGraph).mockResolvedValue(catalog);
  applyCatalog(catalog);
  vi.mocked(readGraph).mockImplementation(async (_, body) => {
    const { id } = JSON.parse(JSON.stringify(body));
    return {
      hits: [
        {
          graph: id,
          uid: "TEST-0001",
          kind: "block",
          title: "Venue",
          text: id === "Demo" ? "Friday" : "Monday",
        },
      ],
    };
  });
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Answer 0 for " + thread.id + ".")).toBeVisible();
  const editor = page.getByTestId("composer-editor");
  await editor.click();
  await insertText("When? ((TEST-0001))");
  await userEvent.keyboard("{Enter}");
  const option = page.getByRole("button", { name: /Other.*Monday/ });
  await expect.element(option).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(option).not.toBeInTheDocument();
  expect(dispatchedCommands().some((c) => c.type === "message.dispatch")).toBe(false);
  expect(readComposerDraftPrompt(scopeThreadRef(ENVIRONMENT_ID, thread.id))).toBe(
    "When? ((TEST-0001))",
  );
  await editor.click();
  await userEvent.keyboard("{End}{Enter}");
  await option.click();
  await vi.waitFor(() =>
    expect(dispatchedCommands().find((c) => c.type === "message.dispatch")).toMatchObject({
      context: { records: [{ kind: "roam-block", payload: { graph: "Other", text: "Monday" } }] },
    }),
  );
  applyCatalog({ graphs: [], revision: 2, cleanup: 0 });
  vi.mocked(readGraph).mockReset();
  vi.mocked(manageGraph).mockReset();
});
