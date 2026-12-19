# Roam Chat Context

Ask Codex or Claude Code about your Roam Research notes directly in T3 Code desktop chat. Type `((` to find a block or `[[` to find a page. When a reply cites a block, you can read its text inline and open the original in Roam.

**Unofficial integration.** This project is independent of T3 Tools Inc. and Roam Research.

## What the model sees

Suppose a block on `[[Venue notes]]` says *Confirm the venue by Friday.* If you want the model to tell you the deadline, cite the block.

| In the composer | What gets attached when you send or queue |
| --- | --- |
| Type `((confirm the` and select the block | The block text, its page title and source identifiers. The model can answer “Friday.” |
| Type `[[Ven` and select **Venue notes** | The page title and source identifiers. The deadline stays on the page. |
| Paste a block reference like `((abc123XYZ))` | The matching block. If more than one graph matches, you choose which one to use. |

A local helper searches your Roam graphs (collections of notes) through Roam’s cloud API. Roam can stay closed.

**What gets shared** — New graphs are available to all current and future local projects by default. Each enabled graph receives Roam search terms as you type. Your model provider gets the cited context when the message runs. T3 saves citations with messages, so editing a note or removing access later leaves earlier copies intact. Use backticks for literal examples.

## Before you start

- **Desktop** — Use the official T3 Code desktop. This connector supports one Codex or Claude Code model in a local project’s main chat. Phones, remote clients, side chats and multi-model sends are outside its scope.
- **macOS** — This source branch supports the signed Apple silicon **T3 Code (Beta) v0.1.16** stable release. See [Mac setup](SETUP.md#macos-on-apple-silicon) for the exact bundle, Keychain and manual checks. The published 0.10.0 archive is Linux-only.
- **Linux** — Use T3 Code Nightly and its matching `t3` CLI on Arch-family Linux on x86-64 (tested on Omarchy), a graphical systemd user session, an unlocked Secret Service keyring and working unprivileged Bubblewrap. Allow at least 10 GiB free and internet access for the build.
- **Roam** — You’ll need permission to create a [read-only API token](https://roamdocs.fyi/help/create-api-tokens) for a hosted, unencrypted graph.
- **Trust** — A [custom frontend](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md) can access your conversations, connected environments and commands. Review the source before installing. Enable unattended builds only if you trust the upstream releases and dependencies.

## Install

Keep your existing T3 desktop. The installer builds just the chat interface and installs a local helper. No separate T3 fork or Roam extension is required.

**On a Mac**, follow [macOS on Apple silicon](SETUP.md#macos-on-apple-silicon), then return to [Connect a graph](#connect-a-graph).

**On Linux**, start with an up-to-date Arch system and install any missing prerequisites. The installer requires Node.js 24 or newer and system Python 3.11 or newer.

```bash
sudo pacman -S --needed git nodejs npm python python-yaml libsecret zenity bubblewrap libarchive xorg-server-xvfb ca-certificates
```

As your regular desktop user, clone the repository into a permanent directory you own. The helper runs from there. Avoid spaces and special characters in the path.

```bash
git clone https://github.com/harpreetchima/roam-chat-context.git ~/src/roam-chat-context
cd ~/src/roam-chat-context
```

If you downloaded the [release source](https://github.com/harpreetchima/roam-chat-context/releases/latest) instead, open a terminal in the extracted folder. Run the remaining commands from the repository root.

```bash
t3 --version
./install.sh --check
```

Confirm the printed nightly matches the desktop you run. Wait for **Prerequisites verified**. Then install with manual update checks.

```bash
./install.sh
```

The first build takes several minutes. After testing the frontend, the installer starts the helper, enables it at login and prints a folder path, normally `~/.local/share/roam-chat-context-frontend`.

Save unsent drafts. In T3, press **Alt** if the menu is hidden, choose **View → Use Custom Frontend…**, and select the printed folder. Choose **Trust and Use** to reload the window. You should now see **Settings → Roam Research**.

## Connect a graph

1. Open **Settings → Roam Research**. From the repository root, run `./roam.sh connect`. Enter the code from the desktop dialog in Settings within ten minutes and choose **Connect Roam**. Pair once per profile. Pairing a new profile revokes the previous one.
2. In Roam, open **Settings → Graph → + New API Token** and select **read-only**. In T3, choose **Add graph**, enter the graph name from its URL and paste the token into **API key**. Keep the token and pairing code out of chat.
3. Leave **All local projects by default** checked to include current and future local projects. To start with no projects, uncheck it before saving.
4. Choose **Test connection**. Look for **Read access verified**, then choose **Save**. The helper stores the key in your desktop keyring. The test confirms read access but cannot rule out edit access.

### Change project access

Open **Settings → Roam Research → Project access** beside a graph. With **All local projects by default** on, uncheck any projects you want to exclude. Turning the default off clears local access so you can check just the projects you want. Turning it back on includes every local project again. Changes take effect immediately. Click **Done** to close.

These controls work the same way on macOS and Linux. Existing graphs retain their access choices on upgrade. To include all projects for a previously saved graph, enable the default once in **Project access** on that computer. The published v0.10.0 archive predates this option.

### Try it without sending a message

In an empty draft in an enabled project, type `((` followed by at least two characters from a harmless block you know. Look for an excerpt and graph name. Highlight a result with the arrow keys and press **Tab** or **Enter** while the menu is open. You should see the reference in your draft. Clear the draft to finish the check.

You can also type `[[` to search page titles. Results from multiple graphs are interleaved. There is no default graph. If a pasted reference is ambiguous, choose a source or press **Escape** to keep editing.

Click a resolved reference in a reply to **Copy text**, **Copy reference** or **Open in Roam**. The label **Current in Roam** means the app fetched text for display after the reply finished. That lookup never changes the model’s earlier input.

## Updates, recovery and removal

Run `./nightly.sh check` to check for compatible frontends now. On macOS this checks only the reviewed installed version. On Linux, to enable daily checks at 3 AM local time, run `./nightly.sh install 03:00`. You decide when to upgrade T3 itself.

If the interface stops loading, choose **View → Restore Bundled Frontend**. This clears the folder selection. Follow the [recovery steps](SETUP.md#when-a-nightly-changes) to select it again after a matching build is ready.

- [Check a connection](SETUP.md#check-a-connection-without-sending-a-message) or [change the schedule](SETUP.md#control-updates).
- [Remove the helper and credentials](SETUP.md#data-and-removal). Switch back to bundled T3 before deleting the frontend folder.
- Read the [changelog](CHANGELOG.md) and [tested nightly versions](DESIGN.md#progress-and-decisions).

To contribute, find the [relevant component](#where-to-make-changes) and run the [quick checks](#verify-a-change). Changes to the composer, provider context or patches also need the full frontend build.

## Technical reference

### Where to make changes

| Area | Entry points and behavior |
| --- | --- |
| Graph settings | [RoamSettings.tsx](frontend/components/settings/RoamSettings.tsx) manages pairing, connection tests and project grants. [catalog.ts](helper/catalog.ts) stores graph metadata, checks grants and uses Keychain on macOS or Secret Service on Linux for keys. |
| Search and lookup | [Composer.tsx](frontend/roam/Composer.tsx) starts suggestions. [client.ts](frontend/roam/client.ts) combines results and resolves choices. [roam.ts](helper/roam.ts) calls Roam’s search and query endpoints. |
| Message context | [references.ts](frontend/roam/references.ts) parses references, binds selections to graph identities and builds saved citations. [Inline.tsx](frontend/roam/Inline.tsx) prefers the saved text and can look up at most ten additional block IDs per completed reply. |
| Desktop connection | [transport.ts](frontend/roam/transport.ts) retains desktop authorization in IndexedDB and requests project sessions from the [helper](helper/listener.ts) at `127.0.0.1:39548`. Both ends share [wire.ts](helper/wire.ts). |
| T3 integration | [source.py](updates/source.py) pins upstream revisions and patch digests. It applies [patches](patches/) and copies [frontend modules](frontend/) and the shared wire file into a disposable T3 checkout. Edit the originals in this repository. |
| Build and recovery | [nightly.py](updates/nightly.py) discovers releases. [build.py](updates/build.py) fingerprints inputs and verifies tests. [publish.py](updates/publish.py) stages assets. [loader.js](updates/loader.js) selects an exact version at startup. |

[install.sh](install.sh) uses [package-lock.json](package-lock.json) for the local toolchain. On a fresh Linux installation, `--daily` opts into 03:00 local time and `--daily 04:45` sets a custom time. Reinstalling without a scheduling flag preserves the timer setting. See [storage paths](SETUP.md#data-and-removal) for the XDG directories and keyring service.

### Verify a change

Run these quick checks from a separate development checkout. On macOS, use `.venv/bin/python3` in place of `/usr/bin/python3` after [Mac setup](SETUP.md#macos-on-apple-silicon). `npm ci` replaces its dependency directory.

```bash
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm test
/usr/bin/python3 -B -m unittest discover -s updates
/usr/bin/python3 -B -m unittest discover -s tests
```

The helper tests use synthetic graphs and an in-memory keyring. The Python suites check patch application, build selection, recovery and timer behavior with temporary files and a simulated service manager. Before sharing, run `/usr/bin/python3 -B scripts/check-release.py --staged` for the Git index or omit `--staged` for the committed tree. Review the archive and commit identities as well.

For a full build, use a fresh account with the [installation prerequisites](#before-you-start). Start in the repository root.

```bash
./install.sh --check
./install.sh --prepare-only
```

This downloads build tools, verifies the installed Mac app or downloads a matching Linux desktop, runs [frontend checks](checks/verify.sh) and [provider replays](checks/RoamContext.integration.test.ts), then tests launch and reload in a disposable profile. It stages the build without enabling services or changing the selected frontend. Look for **Prepared only**. If it fails, `./nightly.sh status` lists the build state and log path. These checks use simulated Roam data and send no live model requests.

### License and attribution

[MIT](LICENSE) covers original connector code. [T3’s MIT notice](LICENSE-T3) covers upstream code in the patches and adapted source. This repository distributes source only. See the [upstream trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md) before redistributing builds.
