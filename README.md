# Roam Chat Context

Ask Codex or Claude Code about your Roam Research notes in T3 Code desktop chat. Type `((` to find a block or `[[` to find a page or local Markdown note. When a reply cites a block, read it inline or open the original in Roam.

**Unofficial integration.** This project is independent of T3 Tools Inc. and Roam Research.

## What the model sees

Suppose a block on `[[Venue notes]]` says *Confirm the venue by Friday.* To ask about the deadline, cite the block.

| In the composer | What the model receives when the message runs |
| --- | --- |
| Type `((confirm the` and select the block | The block text, its page title and source identifiers. The model can answer “Friday.” |
| Type `[[Ven` and select **Venue notes** | The page title and source identifiers. The deadline stays on the page. |
| Select **Project outline** labeled **Vault · Studio · Plans/001.md** | The selected Markdown, including frontmatter, with its vault label, title, relative path and source identifiers. |
| Paste a block reference such as `((abc123XYZ))` | The matching block. If several graphs match, you choose the source. |

A local helper searches your Roam graphs (collections of notes). T3 detects whether each graph uses Roam Desktop or Roam Cloud from the token you paste. You keep your existing T3 desktop and load a matching chat interface. No separate T3 fork or Roam extension is required.

**Before connecting a graph**, decide which projects can search it. New graphs cover **all current and future local projects** by default. Without a vault, each enabled graph receives search terms as you type. T3 saves cited context with sent and queued messages. Removing access later leaves those copies intact. Use backticks for literal examples.

## Before you start

This guide describes the **unreleased** connector in this checkout. [Release 0.11.0](https://github.com/harpreetchima/roam-chat-context/tree/v0.11.0) uses manual pairing, supports Cloud only and requires v0.1.16 on Mac. [Existing graphs keep their permissions](#change-project-access) when you upgrade.

| Platform | Required T3 desktop | Frontend update checks |
| --- | --- | --- |
| [Apple silicon Mac](#macos-on-apple-silicon) | Signed **T3 Code (Beta)** stable **v0.1.16** or **v0.1.17** in `/Applications` | Manual, for that exact build only |
| [Arch-family Linux x86-64](#linux-on-x86-64) | **T3 Code Nightly** and its matching `t3` CLI | Manual or optional daily timer |

Use one Codex or Claude Code model in a local project’s main chat. The connector does not support Windows, Intel Macs, other macOS builds of T3, remote clients, phones, side chats or multi-model sends.

You need Node.js 24 or newer, npm, Git, Python 3.11 or newer, internet access and, for graph access, permission to create a read-only token.

**Review the source before installation.** A [custom frontend](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md) can read conversations, access connected environments and run commands. The installer downloads upstream source, dependencies and test tools.

## Install

Use a permanent checkout of the version you intend to run. Open a terminal in its root. The helper runs from there at login. For a published version, follow the instructions in its [release archive](https://github.com/harpreetchima/roam-chat-context/releases).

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

1. In T3, open **Settings → Roam Research**. If you already see **Add graph**, skip to step 2. Otherwise choose **Connect this device**. Check that the three groups of characters in the system dialog match the ones in T3, then choose **Allow**. Cancel any unexpected or mismatched request. You only need to approve the profile once.
2. Create a dedicated **read-only** token under **Settings → Graph** in Roam. See the table below. Append-only tokens cannot search.
3. In T3, choose **Add graph**, enter the graph name from its URL and paste the token into **API token**. T3 shows the destination immediately. Pasting alone sends no request.
4. Check **All local projects by default**. Clear it if you want to choose specific projects after saving.
5. Choose **Test connection**, look for **Read access verified** and choose **Save**. The helper verifies access again and stores the token in Keychain on macOS or Secret Service on Linux. A successful read cannot rule out extra write permissions.

| What T3 shows | Where to create the token | Where this graph receives searches |
| --- | --- | --- |
| **Cloud** | [API Tokens → New API Token](https://roamdocs.fyi/help/create-api-tokens) | Roam’s servers. Roam can stay closed. Use this for an unencrypted hosted graph. |
| **Desktop** | Local API Tokens → New Local Token on this computer | [Roam Desktop](https://github.com/Roam-Research/roam-tools). Keep the hosted graph open and unlocked. Use this option for encrypted graphs. Desktop requests stay on this computer and never switch to Cloud. |

**For local-only searches**, exclude all Cloud graphs from the project. Block searches and bare references can reach every enabled graph. When a message runs, the selected context goes to your provider. T3 retains queued and sent citations.

Use **Replace key** to switch a graph between Cloud and Desktop. Its saved label and project access stay intact until a replacement succeeds. Older entries show **Test connection to identify** until a successful test or replacement. [Connection help](SETUP.md#check-a-connection-without-sending-a-message) covers encrypted graphs, approval failures and **Use a pairing code instead**.

### Cite a local Markdown note

1. Connect this device as in step 1 above. You can use a vault without a graph.
2. Under **Settings → Roam Research → Markdown vaults**, use **Choose folder** to select a trusted local folder. If you use [Vaults](https://github.com/sweenzor/roam-vaults), choose the same folder directly. T3 cannot discover Roam’s private folder handles.
3. Open **Project access** beside the folder. Select each local project that may search filenames and headers and read chosen notes. New vaults start with no access.
4. Type `[[proj`. Choose the **Vault** row to cite the note, or the graph row to cite just the Roam page. The draft chip identifies your source. When you send or queue, T3 reads the chosen file and saves its Markdown. Open a saved citation to read or copy that text.

With a vault enabled, page suggestions start with vaults and confirmed Desktop graphs. **Search other graphs online** sends just the current query to the remaining enabled graphs, including Cloud and unidentified connections. Editing the query, closing the menu or changing connections resets this choice. Block suggestions still search every enabled graph.

**Sending or queuing a bare `[[page]]` outside code sends its title to every enabled graph, including Cloud**, even without an online search or a match. With no graphs, bare references stay literal. A bound graph citation targets its graph. Vault citations and links inside saved Markdown never trigger graph lookups.

Search matches a `.md` relative path without its extension or a frontmatter title, ignoring case. For duplicate titles, include the folder path to find a specific note. The helper skips hidden entries, symlinks, nested `.gitignore` exclusions and Obsidian’s excluded files. Unreadable notes and folders with unreadable exclusion rules are skipped. An unreadable root policy blocks the vault. Slow searches may show incomplete results and omit later matches, even an exact title. Selecting a result still requires full validation. Before reading the selection, T3 checks the path, file type and identity of the opened file. These checks cannot guarantee containment if another process rearranges directories during a read.

The helper reads notes up to 256,000 bytes. Each attachment must also fit in 64,000 serialized JSON characters, including metadata and escaping. A note can appear in search and still be too large to attach.

A missing, replaced, excluded or oversized note leaves the draft in place. Select the note again if your editor saves by replacing the file. Restore access and retry or remove the chip. **Remove** revokes future access and leaves files intact. T3 retains sent and queued copies, even after the file changes or you revoke access. The provider receives the saved copy when the message runs.

Remove all vaults before switching back to a helper without vault support. Older helpers reject catalogs that contain vaults.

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

## Updates, recovery and removal

Run `./nightly.sh check` on either platform. On macOS this checks only the installed stable build. On Linux, `./nightly.sh install 03:00` enables daily checks at 3 AM local time. You control when T3 itself updates.

If the interface stops loading, choose **View → Restore Bundled Frontend**. This clears the folder selection. Follow [Mac recovery](SETUP.md#manual-checks-and-recovery-on-the-mac) or [Linux recovery](SETUP.md#when-a-nightly-changes) before selecting the folder again.

- [Check a connection](SETUP.md#check-a-connection-without-sending-a-message), [change the Linux schedule](SETUP.md#control-updates) or [remove the helper and credentials](SETUP.md#data-and-removal).
- See the [changelog](CHANGELOG.md), [implementation results](DESIGN.md#implementation-results) and [release history](DESIGN.md#progress-and-decisions).
- To contribute, find the component below and [verify your change](#verify-a-change). Changes to the composer, permissions or patches also need a full build.

## Technical reference

### Where to make changes

| Area | Entry points and responsibilities |
| --- | --- |
| Permissions | [RoamSettings.tsx](frontend/components/settings/RoamSettings.tsx) presents the per-graph choice. The client and [catalog.ts](helper/catalog.ts) share [access.ts](helper/access.ts). The helper checks the environment, project and catalog revision on reads. |
| Search and context | [Composer.tsx](frontend/roam/Composer.tsx) starts suggestions. [client.ts](frontend/roam/client.ts) resolves choices and lazily creates project sessions. [roam.ts](helper/roam.ts) queries Roam. [references.ts](frontend/roam/references.ts) builds saved citations and [Inline.tsx](frontend/roam/Inline.tsx) renders them. |
| Desktop connection | [transport.ts](frontend/roam/transport.ts) stores desktop authorization in IndexedDB and requests sessions from the [helper](helper/listener.ts) at `127.0.0.1:39548`. [approval.ts](helper/approval.ts) controls the system dialog. Both ends share [wire.ts](helper/wire.ts) and [token.ts](helper/token.ts). |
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

For the full build, run `./install.sh --prepare-only` from the checkout root in a fresh test account. It downloads dependencies and runs [frontend checks](checks/verify.sh), [provider replays](checks/RoamContext.integration.test.ts) and a disposable desktop launch and reload. Both platforms exercise [Settings and pairing](checks/settings.cjs). macOS also tests same-version rollback and bundled recovery. It uses synthetic data and sends no live model requests.

Look for **Prepared only**. The build is staged without enabling services or switching the user's frontend. For failures, `./nightly.sh status` shows the build state and log path. See [source checks](SETUP.md#source-checks) for the separate macOS Keychain test.

### License and attribution

[MIT](LICENSE) covers original connector code. [T3’s MIT notice](LICENSE-T3) covers upstream code in the patches and adapted source. This repository distributes source only. See the [upstream trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md) before redistributing builds.
