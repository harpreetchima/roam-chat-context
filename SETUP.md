# Operating Roam Chat Context

For a first installation and graph access, follow the [README](README.md). Run commands below in the checkout used to install the services. The checkout must stay in place.

## Check a connection without sending a message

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

The installer enables verified build selection. The optional user timer checks for releases and builds compatible frontends. It never replaces the installed T3 application, edits this repository, updates its own code or schedules a desktop restart. Switching frontends can reload the window. Save drafts before changing the selection.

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

For maintainers, start with the fast local tests from a clean checkout. The installer performs the longer upstream and packaged tests.

```bash
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm test
/usr/bin/python3 -B scripts/check-release.py
/usr/bin/python3 -B -m unittest discover -s updates
/usr/bin/python3 -B -m unittest discover -s tests
./install.sh --check
```

Run `./install.sh --prepare-only` in a fresh account to exercise a cold build. The test harness uses a disposable desktop profile and simulated graph responses. It never needs a real key. Use a separate test session for service activation. A replacement `HOME` alone does not isolate the user service manager or keyring.
