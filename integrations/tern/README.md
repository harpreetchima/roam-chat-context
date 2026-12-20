# Roam Context Picker for Tern

This is an installable Tern plugin for the shared `roam-picker` helper. It
opens a picker beside the focused project pane, searches pages or blocks as
you type, resolves the selected result, and copies the helper's complete
clipboard text. Copying never submits or changes the Tern composer draft.

The plugin intentionally has no Roam credentials. The helper owns credentials,
project checks and graph access. Install the helper so `roam-picker` is on
`PATH`, then install this folder with:

```sh
tern plugin install github.com/harpreetchima/roam-chat-context/integrations/tern
```

From the project root, grant a graph before searching it:

```sh
roam-picker allow GRAPH
```

Use **Pick Roam block** (`⌥⇧⌘R`) or **Pick Roam page** (`⌥⇧⌘P`) from the
Tern command palette or their shortcuts. Once the picker is open, typing
`((fragment` switches it to block search and `[[fragment` switches it to page
search; the two-character prefix is removed before invoking the helper. The
focused pane must be inside the project whose graph access should be used. The
plugin first runs `git rev-parse --show-toplevel`, then passes that absolute
root as the process working directory to `roam-picker`.

## Local fixture check

The fixture test uses a temporary Tern configuration and a fake `roam-picker`
executable. It never reads an account, keychain, Messages database or live
Roam graph, and it does not install or link a plugin into the user's Tern
configuration.

```sh
node --test integrations/tern/test/*.test.mjs
```

When `tern` is installed, the test also asks it to validate the manifest in a
temporary configuration. The package can also be type-checked against the SDK
version installed locally:

```sh
tmp=$(mktemp -d)
tern plugin types "$tmp"
luau-lsp analyze --platform=standard --definitions="@tern=$tmp/tern.d.luau" \
  integrations/tern/host.luau integrations/tern/window.luau
rm -rf "$tmp"
```
