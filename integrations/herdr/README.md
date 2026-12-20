# Roam picker for Herdr

This Herdr app mod opens a native picker over the current project. It searches
the local `roam-picker` helper, shows page or block previews, and resolves the
selected result before copying the helper's `copy` string to the system
clipboard. It never submits text to a terminal or agent.

The mod uses Herdr's argv-based `exec` API. Search and resolve run with the
canonical Git project root as their working directory, so the helper can apply
project grants. No shell is involved and no credentials are read by the mod.

## Install

From the repository root, copy the mod folder into the Herdr app home (do not
replace an existing folder with the same name):

```sh
app_home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mkdir -p "$app_home/mods"
test ! -e "$app_home/mods/roam-picker" || { echo "roam-picker is already installed" >&2; exit 1; }
cp -R integrations/herdr/mods/roam-picker "$app_home/mods/roam-picker"
```

The Herdr app hot-reloads the mod. Open the command palette and choose **Open
Roam picker**, or merge the optional shortcut from `integrations/herdr/keys.json`
into your own `keys.json` (the default is `Ctrl+Shift+R`; choose another key if
that is already in use).

Install the shared CLI separately and grant graphs from each project root:

```sh
roam-picker allow GRAPH
```

The helper enforces graph access and returns the JSON contract consumed by this
mod. It must be available on `PATH` in the environment Herdr uses.

## Use

Open the picker while a Herdr space is focused inside a Git checkout. Select
**Blocks** or **Pages**, or start the query with `((` for blocks or `[[` for
pages. The prefix is removed before searching, so type at least two characters
after it. Use the arrow keys or mouse to choose a result. Enter (or click a
result) resolves the complete item, copies its `copy` value, shows a
confirmation, and closes the overlay. The
clipboard contents remain available for manual paste into the draft you were
editing; nothing is sent automatically.

If the project is not a Git checkout, or `roam-picker` is missing from `PATH`,
the picker leaves the overlay open and reports the concise error. Results are
limited and preview text is clipped by the helper and the mod for responsive
rendering.

## Verify locally

The tests use only synthetic JSON fixtures and never invoke the helper or read
real Roam data:

```sh
node --test integrations/herdr/test/picker.test.mjs
herdr-app check integrations/herdr/mods/roam-picker
```
