# Operating Roam Chat Context

For a first installation and graph access, follow the [README](README.md). Run commands below in the checkout used to install the services. The checkout must stay in place.

## macOS on Apple silicon

The macOS installer requires the signed **/Applications/T3 Code (Beta).app** stable v0.1.16 or v0.1.17 on arm64. It checks the bundle version, T3 Tools signature, Gatekeeper assessment, archive digest and bundled CLI against the matching release ([v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16) or [v0.1.17](https://github.com/pingdotgg/t3code/tree/v0.1.17)). The app label “Beta” is part of its name. The installer neither changes channels nor edits the app. The `t3` shim can be absent from your PATH.

Use a logged-in graphical session with an unlocked login Keychain, Apple developer tools with Swift and Git, native Node.js 24+ with npm, and Python 3.11+ with PyYAML. The tested setup used macOS 26.7.1, Xcode, Node 25.9.0 and Python 3.11.15. Allow about 20 GiB free for the initial download, two builds, tests and swap. The installer checks for at least 10 GiB. Keep this checkout in a permanent user-owned directory.

From the checkout root, set up a local Python environment. Substitute a newer Python 3 executable if needed.

```bash
python3.11 -m venv .venv
.venv/bin/python3 -m pip install --only-binary=:all: PyYAML==6.0.3
./install.sh --check
./install.sh
```

Use `./install.sh --prepare-only` before installation to stage and verify without installing the LaunchAgent. The full installation can reuse the verified build. Test windows may briefly appear. They use synthetic notes and disposable profiles. The offline tests use a deny-by-default macOS sandbox, mock Chromium Keychain, isolated T3 home, private temporary checkout and separate user data. macOS cannot nest Electron’s process sandbox inside this policy. The test processes use `--no-sandbox` inside the outer policy. The installed desktop’s normal launch and Gatekeeper settings stay unchanged. If the sandbox probe fails, stop and review the error.

The installer starts a per-user helper at login. It leaves your live frontend selection alone. **Save your drafts** before switching. In T3 choose **View → Use Custom Frontend…**, paste the printed path (normally `~/.local/share/roam-chat-context-frontend`) and choose **Trust and Use** if you trust the code. This reloads the window and replaces any earlier selection. Open **Settings → Roam Research** and follow [Connect a graph](README.md#connect-a-graph). Run `./roam.sh connect` locally to display the one-time code. Enter a read-only key only in Settings.

### Upgrading from the v0.1.16-only loader

The loader now recognizes both reviewed versions. The installer refuses to overwrite a different trusted loader. If you already installed the previous release, save your drafts, choose **View → Restore Bundled Frontend** and quit T3. Keep the helper checkout in its original location and update its source. Move the old frontend folder (`~/.local/share/roam-chat-context-frontend` by default) to a fresh backup location. If you previously used `--prepare-only`, also move the old staging folder (`~/.local/state/roam-chat-context-updater/prepared` by default) aside. Reinstall, verify the version below and select the freshly built folder. Keep your graph settings and Keychain entries in place.

### Manual checks and recovery on the Mac

Use the exact installed version in the commands below. Substitute `v0.1.16` if you still run that release.

```bash
./roam.sh status
./nightly.sh status
./nightly.sh verify-live v0.1.17
./nightly.sh check --dry-run
./nightly.sh check
```

The historical `nightly.sh` name applies on both platforms. On macOS, checks run only on demand for the installed stable release. “Automatic activation” in status means publishing a verified build to the managed folder after a manual check. The Mac has no update timer. T3 can reload a watched folder when it changes, so save drafts before publishing. Use `./nightly.sh manual` to stage only, then `./nightly.sh auto` to publish. To go back to a previously verified same-version build, run `./nightly.sh rollback v0.1.17` when a backup exists.

For an unsupported app version or failed integrity check, choose **View → Restore Bundled Frontend** and wait for a reviewed matching port. The loader tries a verified previous build for the same version and otherwise offers bundled recovery. Re-select the managed folder after recovery. Leave signature, version and sandbox checks enabled.

`./roam.sh restart` restarts this checkout’s helper. `./roam.sh stop` unloads it until restart or next login. `./roam.sh disable` removes the job and local pairing. To delete graph keys, first remove graphs in Settings while connected. Follow [Data and removal](#data-and-removal) for full cleanup. Never delete a LaunchAgent from another installation.

## Project access on macOS and Linux

New graphs include all current and future local projects by default. To restrict a graph from the start, uncheck **All local projects by default** before saving it. You can then select individual projects.

When upgrading from v0.10.0, save drafts and run `./install.sh` from the updated checkout to update both the helper and the frontend. Existing graphs keep their previous permissions. Open **Settings → Roam Research → Project access** for each graph you want to enable everywhere. Check **All local projects by default**, uncheck any exceptions and click **Done**. See [Change project access](README.md#change-project-access) for details.

## Check a connection without sending a message

On macOS, use the status and verification commands [above](#manual-checks-and-recovery-on-the-mac). On Linux, use the nightly CLI.

```bash
t3 --version
./roam.sh status
./nightly.sh status
tag=$(t3 --version | cut -d' ' -f2)
./nightly.sh verify-live "$tag"
```

The helper should be enabled and active. Verification checks the matching build on disk, its loader and asset hashes. An open window can still be using an older version. Check the actual window under **Settings → Roam Research**. **Test connection** performs a new read. For an end-to-end check, use an empty draft in an authorized project. Type `[[` and two letters from a known harmless page, then cancel and clear just that draft. Do the same with `((` for blocks. Those searches contact Roam. Neither requires sending a model message.

If Settings is missing, check the running app’s version against the CLI and confirm the managed folder is selected. If the keyring is locked, unlock it, run `./roam.sh restart` and click **Reconnect**. Use `./roam.sh connect` only for a new or forgotten profile. **Replace key** tests a replacement before switching. **Project access** applies independently to each graph. If several graphs match a reference, select the source explicitly.

## Control updates

The following scheduling commands apply to Linux. The installer enables verified build selection. The optional user timer checks for releases and builds compatible frontends. It never replaces the installed T3 application, edits this repository, updates its own code or schedules a desktop restart. Switching frontends can reload the window. Save drafts before changing the selection.

| Goal | Command |
| --- | --- |
| See what a check would build | `./nightly.sh check --dry-run` |
| Check and build now | `./nightly.sh check` |
| Enable checks or change the daily time | `./nightly.sh install 03:00` |
| Pause checks and keep the schedule | `./nightly.sh pause` |
| Resume at the saved time | `./nightly.sh resume` |
| Stage future builds without publishing them to the managed folder | `./nightly.sh manual` |
| Enable managed selection of prepared builds again | `./nightly.sh auto` |
| Remove the schedule and switch to preparation only | `./nightly.sh disable` |

The timer follows the system’s local calendar and daylight-saving rules. A skipped wall-clock time may be missed. A persistent timer can catch up when the user manager resumes after downtime. Pausing prevents future starts. Let any current build finish. Running `./install.sh` again enables managed selection and preserves the timer’s existing time and enabled state. An explicit `--daily` enables the timer.

### When a nightly changes

The managed loader chooses an exact match at startup. It can use the previous verified build for that same version. If neither works, the recovery screen offers **Retry** or **Use bundled T3 now**. After eight seconds it requests bundled recovery, which clears the folder selection. Use **View → Restore Bundled Frontend** if the recovery screen cannot finish.

To rebuild after resolving a missing prerequisite or reviewing a failed port, run

```bash
tag=$(t3 --version | cut -d' ' -f2)
./nightly.sh prepare "$tag"
./nightly.sh auto
./nightly.sh verify-live "$tag"
```

If bundled recovery cleared the selection, choose the printed folder again in **View → Use Custom Frontend…**. No new graph setup is needed for an authorized profile. To revert to a previous verified build for this tag, run `./nightly.sh rollback "$tag"`. This requires a previous build and marks the version for review.

- **retryable** indicates temporary trouble such as a network failure. Later checks retry with backoff.
- **needs-review** stops automatic retries. Inspect the local log path from `./nightly.sh status`. Dependency, browser revision, source or test changes may require a reviewed update to this checkout. A new T3 release can break compatibility.
- **quarantined** indicates an integrity or identity problem. Keep using the last working version or bundled desktop. Investigate the release and checksums before proceeding. Do not bypass the checks.

## Data and removal

The following paths show the defaults. XDG environment variables can change them.

| Location | Contents |
| --- | --- |
| `~/Library/LaunchAgents/com.roam-chat-context.helper.plist` | macOS helper job. The private pairing and ready files are under the helper state directory in `runtime/roam-chat-context/`. |
| macOS login Keychain | Local generic passwords for `roam-chat-context-v2`, one random slot per key. The Swift bridge builds in `.tools/` in the checkout. |
| `~/.config/systemd/user/` | `roam-chat-context.service` and optional `roam-chat-context-update.service` and `.timer` |
| `~/.local/state/roam-chat-context/` | Private enrollment and graph metadata. Keep this directory private. |
| Secret Service | API keys under `roam-chat-context-v2` |
| `~/.local/state/roam-chat-context-updater/` | Build receipts, logs, staged builds and selected update mode |
| `~/.cache/roam-chat-context-updater/` | Downloaded browser, runtime, package cache and disposable work |
| `~/.local/share/roam-chat-context-frontend/` | Managed loader, version selections and verified web assets |

1. To remove credentials, choose **Remove** for each graph in Settings while connected. Resolve any pending keyring cleanup with **Retry**. Revoke the keys in Roam separately. **Forget this device** invalidates desktop authorization. Existing chat history remains.
2. Save drafts and choose **View → Restore Bundled Frontend**. Confirm the bundled desktop opens.
3. If you installed a timer, run `./nightly.sh disable`. Let any active check finish. Run `./roam.sh disable`. This removes the helper unit and local profile authorization. It preserves graph metadata and any keys you did not remove.
4. The scripts leave the managed directory intact. Only after confirming it is no longer selected, you can remove that directory, the updater cache and state, and the checkout. Keep private graph metadata until all keyring cleanup has completed.

## Source checks

For maintainers, start with the fast local tests from a clean checkout. On macOS, use `.venv/bin/python3` for the Python commands. After installation, `node checks/keychain.ts` explicitly tests a random disposable slot and deletes it. The regular tests use in-memory credentials. The installer performs the longer upstream and packaged tests.

```bash
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm test
/usr/bin/python3 -B scripts/check-release.py
/usr/bin/python3 -B -m unittest discover -s updates
/usr/bin/python3 -B -m unittest discover -s tests
./install.sh --check
```

Run `./install.sh --prepare-only` in a fresh account to exercise a cold build. The test harness uses a disposable desktop profile and simulated graph responses. It never needs a real key. Use a separate test session for service activation. On macOS the Linux timer tests simulate systemd and GNU file moves. A replacement `HOME` alone does not isolate the user service manager or keyring.
