# Roam Chat Context

**Unofficial integration.** Independent of T3 Tools Inc. and Roam Research.

Bring Roam Research references into T3 Code desktop chat. Type `[[Pag` to find a page, type `((idea` to search blocks, or paste a reference such as `((abc123XYZ))`. Pick a source with the arrow keys and Enter or Tab. The model receives the selected block’s text when the message runs. Resolved references in chat open the source and offer copy actions.

This source-only integration works with the official desktop app through [T3’s custom frontend support](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md). You keep your installed desktop. A local builder fetches matching upstream source, applies the integration and verifies a web build. No separate T3 fork, Roam extension or open Roam window is required.

## Before you start

- **Target** — Arch-family Linux on x86-64 with a graphical systemd user session, a Secret Service keyring, working unprivileged Bubblewrap and at least 10 GiB free for a build. Tested on Omarchy. Other distributions may use a different dynamic loader or browser libraries.
- **Desktop** — install the official T3 Code Nightly and its CLI. Check that `t3 --version` matches your desktop and prints a tag like `t3 v0.1.17-nightly.20261217.6373`. Stable releases, remote clients and phones are outside this version. Use a local main chat with one Codex or Claude Code model.
- **Roam** — use a dedicated read-only Backend API key for each hosted graph. Encrypted graphs cannot be read through this integration. Start with harmless test content.
- **Trust** — a custom frontend has desktop privileges, including access to conversations, connected environments and commands. Review this checkout and its updates. Enable unattended builds only if you trust the upstream release and dependency sources.

## Install

Keep this repository in a permanent, user-owned directory, for example `~/src/roam-chat-context`. The service runs from that path. Use paths without spaces or special characters. No global pnpm, Vite+ or T3 source checkout is needed.

Install missing packages through your distribution. On an up-to-date Arch system the typical prerequisites are

```bash
sudo pacman -S --needed git nodejs npm python python-yaml libsecret zenity bubblewrap libarchive xorg-server-xvfb ca-certificates
```

Use Node.js 24 or newer and system Python 3.11 or newer. Have an unlocked Secret Service provider such as GNOME Keyring. Run the following commands **as your desktop user** from the repository directory.

```bash
./install.sh --check
./install.sh --prepare-only
```

The first command checks local prerequisites, including the isolated display. The second installs locked tooling and downloads Chromium, upstream source, dependencies, Electron and the matching official AppImage. It runs tests and launches the packaged desktop in a disposable profile. It leaves desktop preferences and user services alone. The first build can take several minutes. Preparation is optional and intended for a fresh installation.

Choose **one** installation command. Both reuse a matching verified build, enable the helper at login and prepare the managed folder. They never upgrade the desktop itself.

| Command | Frontend update checks |
| --- | --- |
| `./install.sh` | Manual on a fresh installation. Keeps an existing timer setting. |
| `./install.sh --daily` | Enables a daily check at 03:00 local time, or the time already set. |
| `./install.sh --daily 04:45` | Enables a daily check at the specified local time. |

Save drafts first. In T3, open **View → Use Custom Frontend…** and select the exact folder printed by the installer. Its default location is `~/.local/share/roam-chat-context-frontend`. Select the folder itself, including its top-level loader. The window reloads.

## Connect a graph

1. Open **Settings → Roam Research**. In a terminal in this repository, run `./roam.sh connect`. Enter the one-time code in Settings and choose **Connect Roam**. The code expires after ten minutes. Pairing authorizes one desktop profile and replaces previous authorization. Ordinary restarts reuse it.
2. Choose **Add graph**. Enter the graph name from its URL and the dedicated key in **API key**. Keep both the key and pairing code out of chat. **Test connection** verifies reads. **Save** verifies again and stores the key in your desktop keyring. Successful reads cannot guarantee a read-only key.
3. Choose **Project access**, select the local project and click **Done**. New graphs start with no projects. Repeat for more graphs. Searches cover all graphs granted to the project. There is no default graph.
4. In that project, type `[[` or `((` followed by at least two search characters. Pick a result and check its graph before sending. Press Escape to cancel a choice. Pasted references with several possible sources prompt for a choice. Use backticks to show a literal reference.

**What leaves your computer** — the helper sends search fragments and lookups to the authorized Roam graphs. Block text, page titles and source identifiers can persist in queued messages and chat history. Your model provider receives cited context when the message runs. Page references include the title without the page body or children. A fresh display lookup marked **Current in Roam** does not update prior model context. Removing access leaves saved snapshots in history.

The local helper listens on `127.0.0.1:39548`. Its enrollment key and graph metadata are local to your account. The desktop retains its authorization in its profile. The custom frontend handles keys during entry. Only use a trusted frontend and desktop session.

## Updates, recovery and removal

See the [operations guide](SETUP.md) for verification, daily schedules, recovery after a nightly change, data storage and removal. For how matching builds and isolation work, read the [development plan and test record](DESIGN.md).

## License and attribution

[MIT](LICENSE) covers original connector code. Portions of the integration patches and adapted T3 source are covered by [T3’s MIT notice](LICENSE-T3). This independent project is unaffiliated with T3 Tools Inc. and Roam Research. Product names identify compatibility. No compiled desktop or frontend is distributed here. See the upstream [trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md) before redistributing builds.
