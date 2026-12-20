# Roam Chat Context

Ask Codex or Claude Code about your Roam Research notes in T3 Code desktop chat. Type `((` to find a block or `[[` to find a page. When a reply cites a block, read it inline or open the original in Roam.

**Unofficial integration.** This project is independent of T3 Tools Inc. and Roam Research.

## What the model sees

Suppose a block on `[[Venue notes]]` says *Confirm the venue by Friday.* To ask about the deadline, cite the block.

| In the composer | What the model receives when the message runs |
| --- | --- |
| Type `((confirm the` and select the block | The block text, its page title and source identifiers. The model can answer “Friday.” |
| Type `[[Ven` and select **Venue notes** | The page title and source identifiers. The deadline stays on the page. |
| Paste a block reference such as `((abc123XYZ))` | The matching block. If several graphs match, you choose the source. |

A local helper searches your Roam graphs (collections of notes) through Roam’s cloud API. Roam can stay closed. You keep your existing T3 desktop and load a matching chat interface. No separate T3 fork or Roam extension is required.

**Before connecting a graph**, decide which projects can search it. New graphs cover **all current and future local projects** by default. Each enabled graph receives search terms as you type. T3 saves cited context with sent and queued messages. Removing access later leaves those copies intact. Use backticks for literal examples.

## Before you start

[Roam Chat Context 0.11.0](https://github.com/harpreetchima/roam-chat-context/releases/tag/v0.11.0) supports two desktop configurations. [Existing graphs keep their permissions](#change-project-access) when you upgrade from 0.10.0.

| Platform | Required T3 desktop | Frontend update checks |
| --- | --- | --- |
| [Apple silicon Mac](#macos-on-apple-silicon) | Signed **T3 Code (Beta)** stable **v0.1.16** in `/Applications` | Manual, for that exact build only |
| [Arch-family Linux x86-64](#linux-on-x86-64) | **T3 Code Nightly** and its matching `t3` CLI | Manual or optional daily timer |

Use one Codex or Claude Code model in a local project’s main chat. The connector does not support Windows, Intel Macs, other macOS builds of T3, remote clients, phones, side chats or multi-model sends.

You need Node.js 24 or newer, npm, Git, Python 3.11 or newer, internet access and permission to create a [read-only API token](https://roamdocs.fyi/help/create-api-tokens) for a hosted, unencrypted Roam graph.

**Review the source before installation.** A [custom frontend](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md) can read conversations, access connected environments and run commands. The installer downloads upstream source, dependencies and test tools.

## Install

Choose a permanent folder you own. The helper runs from there at login. Extract the [0.11.0 source archive](https://github.com/harpreetchima/roam-chat-context/archive/refs/tags/v0.11.0.tar.gz) and open a terminal in its root, or clone the release with Git.

```bash
git clone --branch v0.11.0 https://github.com/harpreetchima/roam-chat-context.git ~/src/roam-chat-context
cd ~/src/roam-chat-context
```

Follow the section for your platform. Run the connector scripts as your regular desktop user.

### macOS on Apple silicon

Use a graphical session with an unlocked login Keychain, native arm64 Node.js, Apple developer tools with Swift, and the system `sandbox-exec` and `bsdtar` tools. Allow about 20 GiB free. The installer expects `/Applications/T3 Code (Beta).app`, checks its signature and archive, and uses the bundled CLI. You don’t need a separate `t3` command.

```bash
python3.11 -m venv .venv
.venv/bin/python3 -m pip install --only-binary=:all: PyYAML==6.0.3
./install.sh --check
```

Use a newer Python 3 executable in the first command if needed. If the app fails verification, keep the bundled interface and check the [Mac requirements](SETUP.md#macos-on-apple-silicon). Otherwise continue to [Build and select the frontend](#build-and-select-the-frontend).

### Linux on x86-64

Use a graphical systemd user session, an unlocked Secret Service keyring and working unprivileged Bubblewrap. Allow at least 10 GiB free and avoid spaces or special characters in the checkout path. On an up-to-date Arch system, install any missing packages and check the nightly version.

```bash
sudo pacman -S --needed git nodejs npm python python-yaml libsecret zenity bubblewrap libarchive xorg-server-xvfb ca-certificates
t3 --version
./install.sh --check
```

Confirm that the printed nightly matches the desktop you run.

### Build and select the frontend

After **Prerequisites verified**, save your unsent drafts and run

```bash
./install.sh
```

The installer builds and tests the frontend, starts the helper and prints a folder path. The first build can take several minutes. Disposable test windows may appear on macOS.

In T3, choose **View → Use Custom Frontend…** and select the printed folder, normally `~/.local/share/roam-chat-context-frontend`. On Linux, press **Alt** if the menu is hidden. Choose **Trust and Use** to reload the window. Look for **Settings → Roam Research**.

## Connect a graph

1. Open **Settings → Roam Research**. From the repository root, run `./roam.sh connect`. Enter the code from the desktop dialog in Settings within ten minutes and choose **Connect Roam**. Pairing a new profile replaces the previous one.
2. In Roam, open **Settings → Graph → + New API Token** and choose **read-only**. In T3, choose **Add graph**, enter the graph name from its URL and paste the token into **API key**. Keep both the key and pairing code out of chat.
3. To start with no projects enabled, clear **All local projects by default** before saving. Otherwise leave it checked.
4. Choose **Test connection**. Look for **Read access verified**, then choose **Save**. The helper stores the key in Keychain on macOS or Secret Service on Linux. The test confirms the key can read the graph but cannot rule out edit access.

### Change project access

Open **Settings → Roam Research → Project access** beside the graph. Changes take effect immediately. **Done** closes the dialog.

| Goal | Action |
| --- | --- |
| Include all local projects except a few | Keep **All local projects by default** on and uncheck the exceptions. Future projects are included. |
| Allow only selected projects | Turn the default off. This clears local access. Check the projects you want to allow. |
| Enable every project again | Turn the default back on. This resets earlier exclusions. |

**Upgrading from 0.10.0?** Save drafts and run `./install.sh` in your updated checkout to upgrade both the helper and frontend. Existing graphs retain their selections, including an empty list. Enable the default separately for each graph you want available everywhere on this computer.

### Try it without sending a message

In an empty draft in an enabled project, type `((` and at least two characters from a harmless block you know. Look for an excerpt and graph name. Highlight a result and press **Tab** while the menu is open. The reference should appear in your draft. Clear the test draft when you’re done.

Use `[[` to search page titles. Results from different graphs appear together. There is no preferred graph. If a pasted reference is ambiguous, choose a source or press **Escape** to keep editing.

Click a resolved reference in a reply to **Copy text**, **Copy reference** or **Open in Roam**. **Current in Roam** marks text fetched for display after the reply finished. That lookup leaves the model’s earlier input unchanged.

## Use a picker outside T3

Install the [Tern plugin](integrations/tern/README.md) or [Herdr mod](integrations/herdr/README.md) to search by page or block from a Git checkout. Both use the Git root as the project directory. Choose a result to copy its text and source, then paste it into a draft yourself.

After connecting a graph in T3, put the [picker command](helper/roam-picker.ts) on the PATH used by your desktop app. It runs with Node.js 24 or newer from the same installed checkout. On macOS this checkout includes the Keychain bridge built by the installer.

```sh
# From the connector checkout, with ~/.local/bin on PATH
mkdir -p "$HOME/.local/bin"
ln -s "$PWD/helper/roam-picker.ts" "$HOME/.local/bin/roam-picker"

# From the project root, replace Demo with your saved graph name
roam-picker allow Demo
roam-picker search page "Venue"
roam-picker search block "confirm the"
roam-picker resolve block Demo TEST-0001
roam-picker revoke Demo
```

**Picker access starts empty.** Confirm each graph and directory in a terminal. These permissions are separate from T3’s project list, including its all-projects default. They apply to the exact directory after resolving symlinks. An app can also pass `--project /absolute/path` before the command. Only grant access on a trusted computer. Other programs running as your user can name an allowed directory too.

Search returns JSON with a `hits` array containing the graph name, UID, kind, page title and a short preview. Use the chosen graph and UID with `resolve` to read the full citation in `copy`. The helper reads credentials from the existing keyring. It never includes them in the output. The search terms are command arguments and may appear in local process listings or shell history. The command does not send a prompt.

Revoke access before moving a project. Removing and re-adding a graph in T3 requires a fresh picker grant. Revoking access does not clear earlier clipboard contents.

## Updates, recovery and removal

Run `./nightly.sh check` on either platform. On macOS this checks only the supported stable build. On Linux, `./nightly.sh install 03:00` enables daily checks at 3 AM local time. You control when T3 itself updates.

If the interface stops loading, choose **View → Restore Bundled Frontend**. This clears the folder selection. Follow [Mac recovery](SETUP.md#manual-checks-and-recovery-on-the-mac) or [Linux recovery](SETUP.md#when-a-nightly-changes) before selecting the folder again.

- [Check a connection](SETUP.md#check-a-connection-without-sending-a-message), [change the Linux schedule](SETUP.md#control-updates) or [remove the helper and credentials](SETUP.md#data-and-removal).
- See the [changelog](CHANGELOG.md) and [compatibility record](DESIGN.md#progress-and-decisions).
- To contribute, find the component below and [verify your change](#verify-a-change). Changes to the composer, permissions or patches also need a full build.

## Technical reference

### Where to make changes

| Area | Entry points and responsibilities |
| --- | --- |
| Permissions | [RoamSettings.tsx](frontend/components/settings/RoamSettings.tsx) presents the per-graph choice. The client and [catalog.ts](helper/catalog.ts) share [access.ts](helper/access.ts). The helper checks the environment, project and catalog revision on reads. |
| Search and context | [Composer.tsx](frontend/roam/Composer.tsx) starts suggestions. [client.ts](frontend/roam/client.ts) resolves choices and lazily creates project sessions. [roam.ts](helper/roam.ts) queries Roam. [references.ts](frontend/roam/references.ts) builds saved citations and [Inline.tsx](frontend/roam/Inline.tsx) renders them. |
| Desktop connection | [transport.ts](frontend/roam/transport.ts) stores desktop authorization in IndexedDB and requests sessions from the [helper](helper/listener.ts) at `127.0.0.1:39548`. Both ends share [wire.ts](helper/wire.ts). |
| macOS | [macos.py](updates/macos.py) checks the exact desktop. [mac_cli.py](updates/mac_cli.py) manages the user LaunchAgent and builds the [Keychain bridge](helper/keychain.swift). [macos_sandbox.py](updates/macos_sandbox.py) separates downloads from offline tests. |
| Linux | [roam.sh](roam.sh) manages the user helper and [service.sh](updates/service.sh) manages the optional systemd timer. [sandbox.sh](updates/sandbox.sh) runs Linux builds and tests with Bubblewrap and Xvfb. |
| T3 integration | [source.py](updates/source.py) pins revisions and applies [patches](patches/) to a disposable checkout. Edit the original [frontend modules](frontend/) and shared helper files here. [build.py](updates/build.py) fingerprints inputs and checks test results. |
| Updates | [nightly.py](updates/nightly.py) selects releases by platform. [publish.py](updates/publish.py) stages verified assets. [loader.js](updates/loader.js) selects an exact match at startup. See [storage paths](SETUP.md#data-and-removal) for local state. |

### Verify a change

Run these checks from a separate development checkout after the platform prerequisites above. `npm ci` replaces its dependency directory. Use `.venv/bin/python3` on macOS or `/usr/bin/python3` on Linux.

```bash
npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm test
python=./.venv/bin/python3
if [ "$(uname -s)" = Linux ]
then
  python=/usr/bin/python3
fi
"$python" -B -m unittest discover -s updates
"$python" -B -m unittest discover -s tests
"$python" -B scripts/check-release.py
```

The helper tests use synthetic graphs and an in-memory keyring. Python tests cover update selection, desktop verification, recovery and simulated service management. The archive check inspects committed files and metadata. Use `--staged` for the Git index. Review the archive and author identities before sharing.

For the full build, run `./install.sh --prepare-only` from the checkout root in a fresh test account. It downloads dependencies and runs [frontend checks](checks/verify.sh), [provider replays](checks/RoamContext.integration.test.ts) and a disposable desktop launch and reload. On macOS it also exercises [Settings and pairing](checks/settings.cjs) and both recovery paths. It uses synthetic data and sends no live model requests.

Look for **Prepared only**. The build is staged without enabling services or switching the user's frontend. For failures, `./nightly.sh status` shows the build state and log path. See [source checks](SETUP.md#source-checks) for the separate macOS Keychain test.

### License and attribution

[MIT](LICENSE) covers original connector code. [T3’s MIT notice](LICENSE-T3) covers upstream code in the patches and adapted source. This repository distributes source only. See the [upstream trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md) before redistributing builds.
