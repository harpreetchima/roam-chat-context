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

A local helper searches your Roam graphs (collections of notes). T3 detects whether each graph uses Roam Desktop or Roam Cloud from the token you paste. You keep your existing T3 desktop and load a matching chat interface. No separate T3 fork or Roam extension is required.

**Before connecting a graph**, decide which projects can search it. New graphs cover **all current and future local projects** by default. Each enabled graph receives search terms as you type. T3 saves cited context with sent and queued messages. Removing access later leaves those copies intact. Use backticks for literal examples.

## Before you start

This guide describes the **unreleased** connector in this checkout. [Release 0.11.0](https://github.com/harpreetchima/roam-chat-context/tree/v0.11.0) uses manual pairing, supports Cloud only and requires v0.1.16 on Mac. [Existing graphs keep their permissions](#change-project-access) when you upgrade.

| Platform | Required T3 desktop | Frontend update checks |
| --- | --- | --- |
| [Apple silicon Mac](#macos-on-apple-silicon) | Signed **T3 Code (Beta)** stable **v0.1.16** or **v0.1.17** in `/Applications` | Manual, for that exact build only |
| [Arch-family Linux x86-64](#linux-on-x86-64) | **T3 Code Nightly** and its matching `t3` CLI | Manual or optional daily timer |

Use one Codex or Claude Code model in a local project’s main chat. The connector does not support Windows, Intel Macs, other macOS builds of T3, remote clients, phones, side chats or multi-model sends.

You need Node.js 24 or newer, npm, Git, Python 3.11 or newer, internet access and permission to create a read-only token for your graph.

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

**For local-only searches**, exclude all Cloud graphs from the project. Each enabled graph can receive the same search. When a message runs, the selected context goes to your provider. T3 retains queued and sent citations.

Use **Replace key** to switch a graph between Cloud and Desktop. Its saved label and project access stay intact until a replacement succeeds. Older entries show **Test connection to identify** until a successful test or replacement. [Connection help](SETUP.md#check-a-connection-without-sending-a-message) covers encrypted graphs, approval failures and **Use a pairing code instead**.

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

**Open in Roam** and labeled links such as `[Venue notes](roam://#/app/Demo/page/TEST-0001)` open the exact page or block in Roam Desktop. Use the graph name and the destination’s UID, including for blocks. This works for Cloud graphs too. The paired helper asks your operating system to open the link when you click it. If the request fails, choose **Open in browser** to use the web version. Ordinary HTTPS links keep their usual behavior.

## Updates, recovery and removal

Run `./nightly.sh check` to check the **installed** T3 version. Checks are manual on macOS. On Linux, `./nightly.sh install 03:00` enables daily checks at 3 AM local time. The timer skips other releases. You can [prepare a specific Linux upgrade](SETUP.md#control-updates) before updating T3 yourself.

If the interface stops loading, choose **View → Restore Bundled Frontend**. This clears the folder selection. Follow [Mac recovery](SETUP.md#manual-checks-and-recovery-on-the-mac) or [Linux recovery](SETUP.md#when-a-nightly-changes) before selecting the folder again.

- [Check a connection](SETUP.md#check-a-connection-without-sending-a-message), [change the Linux schedule](SETUP.md#control-updates) or [remove the helper and credentials](SETUP.md#data-and-removal).
- See the [changelog](CHANGELOG.md), [implementation results](DESIGN.md#implementation-results) and [release history](DESIGN.md#progress-and-decisions).
- To contribute, [start the development frontend](#edit-the-frontend) and [check your change](#verify-a-change).

## Technical reference

### Edit the frontend

Use a separate clone of this repository. For web work you need Git, Node.js 24 or newer, npm, Python 3.11+ with PyYAML and a [supported T3 desktop](#before-you-start). The Mac virtual environment above works. Leave your permanent installation in place.

1. Run `./dev.sh`. The first run fetches the matching T3 source and installs the web and launcher dependencies. Subsequent runs reuse a private [development cache](SETUP.md#development-cache).
2. Confirm the printed version matches **About T3 Code**. Save your drafts. In **View → Use Custom Frontend…**, paste Vite’s **Local** URL. Compare the fingerprint with the terminal before choosing **Trust and Use**. Only trust code you would run with access to your desktop and conversations.
3. Edit [the picker](frontend/roam/Composer.tsx), [Settings](frontend/components/settings/RoamSettings.tsx) or another [frontend module](frontend/). Save to see changes in T3. T3 supplies the backend. Graph reads still require the separately authorized helper.
4. Save drafts and select your managed folder again or choose **Restore Bundled Frontend**. Then press Ctrl+C in the terminal.

The launcher runs no production build or release checks. It leaves your services, saved frontend choice and verified builds alone. Selecting a URL in T3 changes the saved choice.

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

For reference handling, stop the development server and run **`./dev.sh check`**. It prepares the same checkout and runs only [the reference tests](frontend/roam/references.test.ts). It exits without starting the desktop.

Choose other tests by the code you changed. For helper tests, run `npm ci` once or after the lockfile changes. It replaces the dependency directory in this checkout. Use `.venv/bin/python3` on macOS or `/usr/bin/python3` on Linux.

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

For release verification, run `./install.sh --prepare-only` from the checkout root in a fresh test account. It downloads dependencies and runs [frontend checks](checks/verify.sh), [provider replays](checks/RoamContext.integration.test.ts) and a disposable desktop launch and reload. One web build generates routes and assets at the final URL. Staging rejects any file changed by later checks. Both platforms exercise [Settings and pairing](checks/settings.cjs). macOS also tests same-version rollback and bundled recovery. It uses synthetic data and sends no live model requests.

Look for **Prepared only**. The build is staged without enabling services or switching the user's frontend. For failures, `./nightly.sh status` shows the build state and log path. See [source checks](SETUP.md#source-checks) for the separate macOS Keychain test.

### License and attribution

[MIT](LICENSE) covers original connector code. [T3’s MIT notice](LICENSE-T3) covers upstream code in the patches and adapted source. This repository distributes source only. See the [upstream trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md) before redistributing builds.
