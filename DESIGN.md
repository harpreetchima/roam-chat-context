# A thin T3 web integration for Roam Chat Context

Implemented for review · [Development instructions](README.md#edit-the-frontend) · [Linux results and remaining checks](#frontend-implementation-results)

Prepared by Codex · Updated December 23, 2026

[Implementation steps](#implementation-sequence) · [Verification](#verification-strategy) · [Compatibility trial](#december-22-source-trial) · [Earlier setup work](#simpler-t3-setup-encrypted-roam-graphs-and-t3-v0117-for-mac) · [Release history](#progress-and-decisions)

## Overview

A developer should be able to edit the Roam picker, save the file and see the change in T3 without rebuilding or reinstalling anything. Keep Roam Chat Context in its existing standalone repository. Give it one command to prepare a matching T3 web checkout, start live editing and print the address to use in the desktop app.

Harpreet asked for the simplicity of Captains during development while retaining our release protections and newer work. I recommend separating the editable web checkout from the verified build that people install. Both should use the same small set of changes to T3. Only the release process can make a build available for installation.

## The problem

We already [ship our own source](#sharing-roam-chat-context-as-an-independent-source-repository). The maintenance burden comes from where we insert it and what we ask developers to do to see it working.

- **Feedback is slow.** The [documented full check](README.md#verify-a-change) prepares a temporary T3 checkout. On Nightly 6504, the [first build](updates/inside.sh) took 13.05 seconds to generate routes and build the web app. The [final build at the time](https://github.com/harpreetchima/roam-chat-context/blob/136635264839635fa599d676d3abda273c253f8e/checks/verify.sh) took another 13.19 seconds. Six provider replays took 7.98 seconds and 314 tests across 12 selected files took 20.79 seconds. This excludes setup, 23 helper tests, static checks and desktop checks. These figures come from [one recorded run](#verification-evidence).
- **Unrelated T3 changes interrupt updates.** From Nightly 6533, T3 [placed its secrets dialog][thin-dialog] exactly where our patch inserted the Roam source picker. The [previous Linux updater](https://github.com/harpreetchima/roam-chat-context/blob/136635264839635fa599d676d3abda273c253f8e/updates/nightly.py) attempted seven releases through 6614 and stopped each time before running any tests. Removing tests would leave the conflict intact.
- **The installed connector is two commits ahead of main.** Starting on the reviewed GitHub main revision alone would omit the 6504 port and the newer behavior for opening citations in Roam Desktop. [Preserving that work](#current-state) comes first.

## Proposed solution

### One place to edit Roam

Keep the picker, graph selection, reference resolution, citation display, Settings and their tests here. Limit edits in T3 to the places where it needs to call those features. For example, the composer supplies the active project and cursor position. Roam decides whether `[[` or `((` starts a search and which results the user may see. T3 keeps its own editor, keyboard handling, draft storage and send queue.

[Captains][thin-captains] reuses a checkout, copies in its components and installs the web dependencies. Our development command adds the dependencies needed to start T3’s live launcher. Captains can also [fall back to older source][thin-older] when a patch fails. We should keep our exact-version check. A frontend that opens successfully can still send context incorrectly.

### Development, testing and installation

| What I want to do | Proposed workflow | What it costs |
| --- | --- | --- |
| See an edit | Run `./dev.sh`. In T3 choose **View → Use Custom Frontend**, paste the printed local URL and choose **Trust and Use** if you trust the checkout. Edit the original files here. | The first run fetches matching source and dependencies. Subsequent component edits use live reload. |
| Check my change | Run the relevant small test or `./dev.sh check` for a focused frontend check. | Only the chosen checks run. A developer can run the full checks at any time. |
| Prepare or install a release | Keep `./install.sh --prepare-only` for clean staging and `./install.sh` for installation. | Reuse a fully verified match. A missing or stale build still requires full verification before activation. |

Use the [development instructions](README.md#edit-the-frontend) for both `dev.sh` commands and the [installation guide](SETUP.md) for release builds. The [T3 desktop][thin-guide] owns the server, agent connections and choice of frontend. Developers can switch back to the managed folder or to bundled T3 at any time. Selecting a development URL gives its code desktop privileges and can reload the window. Save drafts first.

### Fewer upgrades to maintain

On Linux, have the optional timer prepare the installed version when needed. Let users explicitly prepare their next version before upgrading T3. Leave other releases alone. Keep Mac checks manual. The tradeoff is that an unplanned T3 upgrade may open bundled T3 until its matching frontend is ready.

## Alternatives considered

| Approach | Cost of an ordinary edit | Cost when T3 changes | Confidence before installation |
| --- | --- | --- | --- |
| Keep the current process | A full rehearsal to see the packaged result | Repeated ports and builds for skipped versions | Strong checks for each successful build |
| Copy Captains’ installer unchanged | One production build per install | Smaller dependency set, possible use of older source | No explicit release test suite in the [reviewed installer][thin-captains] |
| **Reuse T3 web for development and verify releases separately** | Live edits after initial setup | Maintain a narrow set of integration points and test selected versions | Keep the existing checks and verify the exact files that ship |
| Build an independent replacement client | Independent UI after a substantial rewrite | Maintain chat, routing, streaming, queues and desktop compatibility ourselves | Would require a much broader parity suite |

T3 documents replacing the web interface. I found no supported API for registering all our composer, send, rendering and Settings behavior in the bundled client. Revisit the integration if T3 exposes those hooks. Prebuilt downloads could shorten first installation, but would require a separate decision on trusted distribution, version coverage and [branding][marks].

## Scope and limitations

Keep the [supported desktop and chat combinations](README.md#before-you-start), helper, read-only access and source distribution. T3 still supplies the web application we build. No changes to an installed T3 application, production server, desktop bridge, provider adapters or upstream repository. No new clients, graph permissions, vault support or T3 update service.

The development cache takes extra disk space. Measure it separately from the current [Linux and Mac build requirements](README.md#install). Release verification still needs platform tools, disposable profiles and access to each supported operating system. A developer working only on the web UI should not need to provision a release test machine.

## How implementation will proceed

1. **Preserve the working connector.** Establish one baseline containing both newer changes. Demonstrate existing behavior before moving code.
2. **Add live development on 6504.** Demonstrate the first working edit on an already supported version. Developers can use that workflow while we work on later versions.
3. **Reduce patch conflicts.** Move Roam behavior and tests into this repository. Verify the changes using the existing release process so we can distinguish integration failures from changes to the build.
4. **Simplify verification and updates.** Try one staged production build, limit automatic work and rehearse upgrades and recovery before changing defaults.

## Risks and unresolved questions

- **Desktop access.** A development frontend can access real conversations and commands. Use synthetic data and an isolated profile for verification. Connecting a trusted development checkout to a personal session is an explicit user choice.
- **Dependency gaps.** Captains builds static files. T3’s [live development launcher][thin-runner] also imports workspace tooling. Test a filtered installation from empty caches. Include required launcher dependencies explicitly if needed.
- **One production build may be insufficient.** Router generation must finish before type checking. Keep the two-build release path if the final assets cannot be built and validated once without changing them.
- **Update policy.** The implementation keeps the configured time and enabled state. The new selection policy takes effect when a user updates the checkout that runs the timer. Users planning an upgrade can [prepare the next release explicitly](SETUP.md#control-updates).

## What success looks like

- From a warm checkout, three successive picker edits appear in the desktop without a dependency install, production build, second T3 backend, provider replay or packaged test. Record time from save to visible change for each.
- An ordinary change to the picker’s result display touches only connector files. A change in T3’s dialog ordering leaves both dialogs usable.
- A simulated feed of eleven releases with a verified, unchanged installed version starts zero builds. A missing installed build starts at most one. An explicitly selected upgrade can be prepared separately.
- The release process rejects development output and incomplete evidence. A failed upgrade leaves the previous build usable, with the same pairing, graph access and saved citations.

---

## Implementation specification for the T3 frontend

### Current state

Reviewed December 23, 2026 in [harpreetchima/roam-chat-context][thin-main] on `chima/t3-frontend-architecture-review`. This worktree and remote `main` were at `ad434adfb8050db9001dc284d820d0bd41eaf02a`. [v0.11.0](https://github.com/harpreetchima/roam-chat-context/releases/tag/v0.11.0) was the latest public release. The installed source and local branch `chima/check-latest-pr-t3-version` both resolved to `1366352`, two commits ahead. T3’s saved selection pointed to the managed folder and its CLI reported Nightly 6504. Neither observation identifies the build in an already open window.

| Local commit in order | What must survive |
| --- | --- |
| `a40104b397e9e32485b59da771e7ec852c5e48a5` | [6504][thin-base] source pin and patch, prior tag selection, shared mentions import, upstream `/fork`, skill types, read-aloud offsets, dependencies, tests and history |
| `136635264839635fa599d676d3abda273c253f8e` | Labeled `roam://` links and citation actions, exact graph and UID validation, helper launch, browser fallback, all four patch updates, Mac test inventories, docs and tests |

These commits were absent from remote main at review. Inspect them locally with `git show`. Relative links such as [source preparation](updates/source.py) open the reader’s checkout. The 6504 patch and link changes become available there after the first step.

**Prior decisions.** [PR #1][pr1] established Mac support and local project defaults. [PR #11][thin-pr11] retained [#7][pr7] and addressed [#4][i4], [#5][i5] and [#6][i6]. Preserve the [tested setup behavior](#implementation-results). [#9][thin-pr9] and [#10][thin-pr10] overlap that work. [Picker shortcuts #12][thin-i12] / [PR #14][thin-pr14] and [vault notes #13][thin-i13] / [PR #15][thin-pr15] were open. Recheck their heads before moving the composer, tests or build inputs. Preserve any work that has since landed, including attribution. Keep pending contributions separate. [Tern][i2], [its PR][thin-pr8] and [Herdr][i3] remain outside this work.

**Instructions.** No repository `AGENTS.md` was present. Follow the current checkout’s instructions, [contributor checks](README.md#verify-a-change), [operating guide](SETUP.md) and the target tag’s [T3 instructions][thin-rules]. Keep private paths, accounts, graph data, raw logs and local service state out of the source archive. No Basecamp discussion specific to this change surfaced in the review.

### Architecture and contracts

Use one source preparation routine in [updates/source.py](updates/source.py) for both workflows. It takes the exact tag, verified upstream commit, reviewed recipe and connector files. It produces a patched web tree and the expected set of changed paths. Development may reuse its own copy. Release verification always starts with a clean, disposable copy.

| Owner | Contract |
| --- | --- |
| Roam helper | [Listener](helper/listener.ts), [catalog](helper/catalog.ts), [access](helper/access.ts) and [reader](helper/roam.ts) own credentials, graph selection policy and authorization of every read. Retain protocol and catalog v2, profile identity, revision checks, grants, exclusions and revocation. Desktop reads stay on direct loopback even when proxies are configured. No redirect or Cloud fallback. |
| Connector UI | [Composer](frontend/roam/Composer.tsx), [client](frontend/roam/client.ts), [references](frontend/roam/references.ts), [inline UI](frontend/roam/Inline.tsx) and [Settings][settings] own Roam decisions. Keep [transport](frontend/roam/transport.ts) as the helper boundary. Bind selected records to graph and UID. Preserve old references and saved snapshots. A block contributes its text and provenance. A page contributes title and identifiers only. |
| T3 web integration | [Reviewed patches](patches/) supply the project, draft, editor and menu events, call Roam before send and queue edits, render returned records and register Settings. Use [T3 context records][thin-records]. Retain upstream hash routing, origin-relative assets, desktop bridge and sanitization. Never deploy changes to T3’s server. The [temporary server test](checks/replay.sh) stays in release verification. |
| Release tools | [Build](updates/build.py) binds inputs to evidence. [Updater](updates/nightly.py) selects jobs and tests the packaged desktop. [Publication](updates/publish.py) verifies and switches the version pointer. [Loader](updates/loader.js) selects only the running tag, then its previous verified build or bundled recovery. Development writes to none of those destinations. |

### Implementation sequence

These are the original acceptance criteria. See [implementation results](#frontend-implementation-results) for the checks completed and the remaining platform work. Use disposable fixtures by default. Personal desktop selection, real graph or keyring use, service changes, merging and publication require corresponding authority.

#### FE-01 · Preserve the baseline

Before editing code, inspect the clean worktree, upstream main, installed revision and both local commits. These are read-only checks for the reviewed history.

```bash
git status --short --branch
git ls-remote origin HEAD
git log --oneline ad434ad..1366352
git diff --stat ad434ad..1366352
git merge-base --is-ancestor a40104b 1366352
```

Carry both commits and this plan into the implementation branch, reconciling any intervening main changes. Keep the original commits reachable. If they are unavailable in a fresh clone, retrieve the reviewed source from the maintainer before porting. Do not edit the installation checkout. Retain the 6504 and desktop link entries in the earlier records and the changes in [README](README.md) and [CHANGELOG](CHANGELOG.md).

**Pass when** the implementation history contains both commits, or a reviewed equivalent diff accounts for all 17 changed files. Verify the source and patch hashes and run the [helper](helper/catalog.test.ts) and [updater](updates/test_updates.py) tests. Reuse the [6504 receipt](#verification-evidence) for the baseline if its inputs and assets still match. Otherwise establish a fresh baseline in a disposable profile. Record pre-existing failures separately.

#### FE-02 · Start development from one command

After FE-01, use the preserved 6504 recipe to add `./dev.sh` and `./dev.sh check`. This step does not depend on a later nightly port. Include the new entry point in the [archive allowlist](scripts/check-release.py). Use a separate development checkout of the connector, outside the permanent helper installation.

1. Resolve the installed version using [the existing platform logic](updates/nightly.py) and [Mac verification](updates/macos.py). Check the CLI against the actual desktop version during setup. Refuse unsupported combinations. Never silently choose a different release.
2. Keep a private, locked cache per connector worktree, platform and upstream commit. Track recipe, tooling and lockfile hashes separately from editable files. Reuse only an owned, matching tree. Report local edits or symlinks that would be overwritten. Invalidate on recipe or tag changes. Never reset an unfamiliar directory.
3. Try Captains’ `--filter '@t3tools/web...'` with the reviewed package manager, frozen lockfile and disabled lifecycle scripts. Verify the root runner, Vite plugin and focused tests from an empty cache on each platform. If filtering fails, report the missing dependency and use the existing locked installation until the smaller set works. Keep this experiment out of release preparation.
4. Copy only declared connector files to their mapped paths. Watch the originals and update changed copies atomically, retaining per-tag import adaptations. Stop on deletion or conflicting edits instead of serving a stale copy. Restart preparation for changes to the mapping or upstream patch. A helper source edit must never restart the user’s service.
5. From the prepared T3 root, run [`vp run dev:web`][thin-dev] on loopback with the [desktop plugin][thin-plugin]. Leave `VITE_HTTP_URL` and `VITE_WS_URL` unset. Print Vite’s actual Local URL and the steps to switch back. Disable development database seeding. Do not start a T3 backend, edit desktop settings, relax helper origins or launch an approval dialog. Stop only the watcher and server owned by this invocation.

**Pass when** cold setup, warm restart, three visible edits and an interrupted sync work in a disposable desktop profile. Verify the helper origin and pairing behavior there. Test two worktrees, a port collision and an unavailable helper. Compare service state, timer, live assets and updater records before and after. Have `./dev.sh check` run the mapped reference tests in the prepared tree and exit with their result, without a persistent Vite server or Electron launch. Both commands must be incapable of producing a release receipt.

#### FE-03 · Put Roam behavior and tests in this repository

Use the FE-01 baseline and the FE-02 development workflow to reproduce the [source trial](#december-22-source-trial). Start with 6504 and keep the earlier recipes working. Review the existing changes to T3 by responsibility.

| In T3 web | Keep in the upstream edit | Move or keep here |
| --- | --- | --- |
| `ChatComposer`, `ComposerCommandMenu` | Supply editor state, render suggestions and apply a chosen replacement through the editor | [Trigger matching](frontend/roam/references.ts), [suggestions and source choice](frontend/roam/Composer.tsx), [selection previews](frontend/roam/draft.ts) |
| `useComposerSend`, `useQueuedRunEdit` | Capture the draft and recheck it after any wait. Let T3 dispatch or update the queue. | [Prepare the context and check input limits](frontend/roam/client.ts). Return an unchanged draft, resolved text and records, cancellation or a recoverable error. |
| Markdown, timeline and Settings | Pass validated destinations and citation records to components. Register the Settings route, navigation and search. | [Links and citations](frontend/roam/Inline.tsx), [graph management][settings] and the [route component](frontend/routes/_chat.settings.roam.tsx) |

An ordinary send must still bypass Roam resolution. Cancel on a changed thread, project, draft, model, attachments or authorization while awaiting a result. Leave the current draft intact. Preserve unrelated context records when editing a queued send. Keep the main-chat and single-model restrictions.

- Mount the source chooser before `{composerForm}`, away from T3’s later secret dialog. Preserve both dialogs and the existing editor wrapper check.
- Limit trigger changes to the two validated import and export statements in `composer-logic.ts`. Require exactly one match for each. Leave adjacent T3 commands intact. Group the Settings import with the other state imports.
- Move the three Roam chat scenarios and transport mock out of `ChatView.browser.test.tsx` into a connector-owned browser suite. Preserve the upstream suite. Isolate Markdown and Settings assertions similarly where existing fixtures permit it.
- Replace the fixed patch and final file counts with reviewed path sets per recipe. Count guarded edits as upstream changes. Validate the generated route tree separately. Update `OVERLAY`, pin digests, [fingerprints and evidence](updates/build.py), [suite selection](checks/verify.sh), [updater tests](updates/test_updates.py) and [Mac inventories](tests/test_macos.py) together. Missing tests must fail even if unrelated upstream tests increase the total.

**Pass when** the source matrix below applies cleanly and negative tests reject absent or duplicate anchors, redirected paths, collisions, unexpected files, altered pins and translation overwrites. Compare the generated diff with FE-01. Account for every upstream edit by purpose and show a picker-only edit with no patch churn. Use the existing build sequence with the revised suite inventory on 6504 and the later conflict case 6640 before changing how artifacts are built. Record any unverified platform separately.

#### FE-04 · Verify the files that will be installed

After FE-03, keep [Linux](updates/sandbox.sh) and [Mac](updates/macos_sandbox.py) release preparation isolated. Preserve the locked package manager, reviewed hooks, disabled install scripts, verified Electron download and separation between dependency downloads and offline execution. Reuse the build ID from [build.py](updates/build.py). In [inside.sh](updates/inside.sh), try the final `vp build --base "/builds/$ROAM_BUILD_ID/"` once in `apps/web` before the web type check. This proposed ordering should also generate the routes.

Run the remaining [checks](checks/verify.sh) against the same source. Compare the asset inventory before and after the tests. Restore the test-only favicon configuration, check the final path set and reverse application of the patch, then stage those exact assets. [Packaged checks](updates/loader-test.cjs) must exercise that staged build before [promotion](updates/publish.py). If a check changes output, fail the candidate. Keep the old sequence until the new one passes the release matrix.

Bind reuse to the exact platform, tag and upstream SHA, reviewed recipe, lockfiles, all mapped files, verifier inputs and complete test evidence. Include new verification logic in `fingerprint()` or increment the recipe version. The original fingerprint excluded `nightly.py` and `publish.py`. Recheck these before activation on both platforms, including the `auto` path. Invalidate stale evidence when changing verification rules. Retain previously verified same-tag recovery artifacts. A developer cache, a passing source check or an arbitrary `dist` directory cannot satisfy installation.

**Pass when** one fresh build produces verifiable assets and a repeat install can reuse them without a second build. Test changed inputs mid-run, a missing extracted test, altered assets, wrong-channel metadata and interruption before the pointer switch. None may replace a working selection. If route generation still requires two builds, document the measured cost and keep both for releases.

#### FE-05 · Limit update work and rehearse rollout

After FE-03 and a decision on scheduling, update [discovery, pending jobs and activation](updates/nightly.py) together. Retain release identity validation, the feed checkpoint, existing job history, locking and retry backoff. Use the verified release path whether or not the FE-04 optimization succeeds.

- For a scheduled Linux check, select only the installed tag under the recommended policy. A valid current match does no build work. A missing or outdated eligible match gets one verification job. Explicit `./nightly.sh prepare <exact-tag>` can target an upcoming Linux release. Honor manual staging versus automatic publication. Never switch the running window to a different tag.
- Keep nonselected jobs in the ledger. Do not drain the backlog during `check` or promote all old staged jobs during `auto`. Preserve `needs-review` and `quarantined`, including after rollback. A previously blocked port needs explicit review and retry. A transient failure remains retryable. Dry run must predict the same queue without changing it.
- Preserve [timer ownership and timing](updates/service.sh), disabled timers, manual Mac checks and both [signed Mac pins](updates/macos.py). Keep T3 upgrades under user control.

**Pass when** [updater fixtures](updates/test_updates.py) cover eleven intervening tags, an unchanged feed, a newly installed skipped tag, explicit preparation, stale receipts, offline retry, rollback, quarantine and concurrent invocations. Verify [Linux install](tests/test_install.py) and [Mac](tests/test_macos.py) behavior. Rehearse a clean install and an upgrade from an existing installation with individual grants and exclusions. Update [README](README.md), [setup and recovery](SETUP.md) and the [changelog](CHANGELOG.md) before release.

### Verification strategy

**Local checks.** These [existing commands](README.md#verify-a-change) run from a separate connector checkout. Run `npm ci` only to provision or refresh dependencies. Choose the tests relevant to the change. On Mac use `./.venv/bin/python3` for the Python commands.

```bash
npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm test
/usr/bin/python3 -B -m unittest discover -s updates
/usr/bin/python3 -B -m unittest discover -s tests
/usr/bin/python3 -B scripts/check-release.py
```

The last command audits committed content. `--staged` checks the index. Review author metadata separately. In a prepared T3 checkout, [focused iteration][thin-checks] supports `vp test run apps/web/src/roam/references.test.ts` and `vp run check <changed-paths>`. Confirm which root tooling each needs before including it in the development command.

**Release evidence.** Run the historical source matrix when changing the recipe. For release candidates, run the relevant platform checks below on the exact versions to be supported. Retain evidence by tag and platform. Keep the historical matrix out of the installer and daily timer.

| Check | Evidence required |
| --- | --- |
| Source preparation | Reproduce the [eleven-tag trial](#december-22-source-trial) and check the older pinned recipes. Verify manifests, translations, lockfile changes and rejection cases. Source checks establish that the integration can be applied. |
| Editor and rendering | In Chromium, exercise `[[` and `((`, keyboard focus, Tab, Escape, accessible labels, cancellation, duplicate matches, code spans, stale lookups, queue edits and removal of references. Test normal slash commands, upstream dialogs where present and an unmodified ordinary send. Check both newly extracted and retained upstream suites. |
| Data and provider input | Run [helper tests](helper/local.test.ts), [profile checks](checks/profile.ts) and all six [offline replay cases](checks/RoamContext.integration.test.ts). Confirm only selected context reaches Codex and Claude fixtures. Denied projects and hidden blocks yield no new content. A locked Desktop graph cannot route to Cloud. Revocation blocks new reads without rewriting earlier messages. No live provider required. |
| Desktop links | On a trusted click or keyboard activation, the paired device may ask the helper to open `roam://#/app/<graph>/page/<uid>` for the validated graph and exact UID. Test labeled links and citation actions. Reject invalid destinations and project-only tickets. Check inert rendering, unchanged HTTPS links, browser fallback on launch failure and no shell invocation. Keep Markdown sanitization and desktop URL restrictions intact. |
| Packaged app | For the migration, exercise Linux 6504, 6640 and the intended upgrade if different. Exercise signed Apple silicon v0.1.16 and v0.1.17 natively for shared releases. Verify scoped lint, types, translations, asset integrity, launch, reload, [Settings and pairing](checks/settings.cjs), lost approval response, project exclusions, same-tag rollback and bundled recovery. Record missing native evidence explicitly. |

Use a disposable graphical account with synthetic graphs and isolated credentials for each full rehearsal. Run the [existing staging commands](README.md#verify-a-change) in that account.

```bash
./install.sh --check
./install.sh --prepare-only
./nightly.sh status
```

Keep automatic activation off in the test account. Never change the user’s update mode to make staging work. Record the connector revision, upstream tag and SHA, platform, elapsed times, disk use, suite names and counts, build count, artifact ID and packaged result. Report fixture results separately from real desktop or graph checks.

### Deployment and recovery

1. Offer development tooling first. Selecting its URL is optional. To leave development, save drafts, reselect the verified managed folder in **View → Use Custom Frontend** or choose **Restore Bundled Frontend**, then stop the development server.
2. For an authorized installation, preserve the working checkout, known-good same-tag build, helper identity, keyring entries, access rules and schedule. Install from a permanent checkout. Recheck the installed version immediately before publication. Promote only after complete verification. If the version changed, keep the candidate staged and resolve the new tag.
3. Run `./roam.sh status` and `./nightly.sh verify-live <exact-tag>`. This verifies the managed files. [T3 watches the root index][thin-watcher] while [Roam switches a version pointer](updates/publish.py). Offer a deliberate reload for a same-version update. Never force a reload for another tag. In the test profile, check the running window’s `data-roam-build` and `data-roam-version` against the receipt, then verify Settings and allowed and excluded projects.
4. On failure, follow [Linux recovery](SETUP.md#when-a-nightly-changes) or [Mac recovery](SETUP.md#manual-checks-and-recovery-on-the-mac). Use `./nightly.sh rollback <exact-tag>` only with a verified previous build for the running tag. Otherwise restore bundled T3. Reselect the managed folder after recovery. Frontend rollback leaves the helper installed. Restore a compatible helper separately if required, without re-pairing or widening access.

### Progress and decisions for the T3 frontend

#### Frontend implementation results

**December 23, 2026 · local Linux x86-64.** Codex retained both commits above in order. The connector still builds T3 web and uses its desktop bridge. One reviewed integration recipe per baseline supplies the upstream edits. Development and releases consume the same mapped files. Neither workflow changes an installed T3 binary.

- **FE-02.** Filtering to web alone left the launcher without `@effect/platform-node`. Adding the scripts workspace installed 33 of 57 projects (1,067 packages on 6504). A fresh `./dev.sh check` took 40.94 s, including downloads. The next took 2.12 s. Both ran 11 tests. One cache occupied 4.9 GiB after serving the desktop. Another trial using a 6640 version fixture caught unstaged translations. The launcher now records the merged catalogs before detecting later edits.
- **Live edits.** A disposable, network-isolated 6504 AppImage used the signed Vite server through `t3code://app`. The test supplied the matching CLI version and a temporary Settings fixture rendering the picker’s unavailable-helper message. Three successive changes to [Composer.tsx](frontend/roam/Composer.tsx) appeared in 1,279, 1,279 and 1,280 ms with the same window marker. These are observed times including locator polling. Vite refreshed the importing components. A deliberate reload then passed [pairing and project defaults](checks/settings.cjs) against a synthetic helper. A second command could not take the cache lock. Two separate connector checkouts passed the focused suite with distinct cache paths. With the usual port occupied, T3 selected another port and left the first listener running.
- **FE-03.** Clean source checks passed on the eleven [trial tags](#december-22-source-trial), 6652, 6656, 6670, 6145, 6360, v0.1.16 and v0.1.17. The checks compared the expected changed paths, ran `git diff --check` and checked that the picker appeared once and the upstream secret dialog count was unchanged. On 6504 and 6640, the original two-build sequence passed with 314 and 333 tests. The three chat cases now run in [one connector suite](frontend/roam/RoamChat.browser.test.tsx). It uses T3’s own fake connection driver at import time with a line-specific lint exception. The helper transport is separately replaceable in tests. The upstream ChatView suite stays untouched.
- **FE-04.** The offline phase builds once with the final asset base. [The inventory](updates/assets.py) records each output file before checks. [Staging](updates/publish.py) compares the post-test files, then checks the copy. Verification binds the recipe, upstream commit, lockfiles, mapped modules and tests. The build ID includes the unique job log name so a fresh attempt cannot collide with files left before an interrupted switch. Reusing a verified result keeps its existing ID.
- **FE-05.** The eleven-release fixture scheduled zero builds for an unchanged installed match and one for a missing one. It also covered a skipped tag becoming installed and explicit advance preparation. The local suites passed 23 helper tests, 33 development and updater tests, and 16 installer and Mac fixture tests. These included existing grants and exclusions, retry backoff, blocked jobs, stale evidence, changed assets, rollback, managed loader protection, lock contention and timer ownership.

**Packaged Linux evidence for [`1177eac`](https://github.com/harpreetchima/roam-chat-context/commit/1177eac9a8be52e33d210c1cf2a3da90db856fa3).** Each disposable staging run used the same verified input digest (`3c901bd80b08` prefix), a clean upstream checkout, a shared dependency download cache and its own updater state. Each passed 23 helper tests, five profile checks, six offline replays, scoped lint and types, web type checking, translations, 13 web and shared suites, and launch, pairing and reload of the staged build in the digest-checked AppImage. Timings include parallel runs and are examples only. The table gives SHA-256 prefixes for the build and its local verification log. Raw logs stay local.

| Nightly | T3 commit | Web and shared tests | One web build | Stage and verify | Build ID | Log digest |
| --- | --- | ---: | ---: | ---: | --- | --- |
| [6504](https://github.com/pingdotgg/t3code/releases/tag/v0.1.18-nightly.20261220.6504) | [`67ee179b5b`](https://github.com/pingdotgg/t3code/tree/67ee179b5bcfe8d8110bb62283f41c4f1304204d) | 314 | 16.09 s | 2m 26.5s | `62f4606bf793` | `f392645c54d0` |
| [6640](https://github.com/pingdotgg/t3code/releases/tag/v0.1.18-nightly.20261222.6640) | [`dae274ea78`](https://github.com/pingdotgg/t3code/tree/dae274ea78fb8dec8b156846eb5f3685ebf1001e) | 333 | 16.56 s | 2m 36.0s | `a1b3d145000c` | `04a5521c84da` |
| [6670](https://github.com/pingdotgg/t3code/releases/tag/v0.1.18-nightly.20261223.6670) | [`5af8b66ed9`](https://github.com/pingdotgg/t3code/tree/5af8b66ed9dac8aebff33296b86fed2af09971b7) | 334 | 15.79 s | 2m 47.1s | `8ce82ca43170` | `ca0cae2a9f29` |

**Recovery.** A repeat 6504 stage reported `Already verified` and created no build log. In a temporary managed folder, `auto` retained the earlier same-tag build `117eb87a4a71`, `verify-live` identified the new build and `check --dry-run` returned an empty queue. In disposable copies, the packaged desktop loaded the previous build with a broken current pointer and returned to bundled T3 without a pointer. Explicit rollback restored the previous ID and held the job for review.

**Limits.** Native Apple silicon installation, Keychain, signed desktop tests and upgrades on each pinned stable release still need verification for this revision. The Linux checks used disposable desktop profiles, simulated service management and synthetic graph and provider data. They did not exercise a live provider, personal graph or an in-place service upgrade. The source check for T3’s secrets dialog verifies placement only.

#### Verification evidence

**December 22, 2026.** Codex checked the installed 6504 connector at `1366352`. The local manifest identified build `ffd897c1e650` (prefix) and verification log SHA-256 `6f6f7692e0fd5a41af4fa3d2cbabcb0b4f1df91087bc6028c31b87cf09737635`. The timings above come from that log. It records 23 helper tests, six replays and 314 web and shared tests after the link change. The [verification script at that revision](https://github.com/harpreetchima/roam-chat-context/blob/136635264839635fa599d676d3abda273c253f8e/checks/verify.sh) selected 12 files. The separate packaged log records a matching boot, pairing, Settings and reload. The [earlier Mac results](#implementation-results) predate both local commits.

#### December 22 source trial

Codex tested the installed recipe and a temporary variation against clean T3 tags. The installed recipe passed source preparation on 6504 and 6517. Each later tag stopped at the composer. Moving the picker alone exposed additional conflicts in trigger types, Settings imports and finally the chat test. The temporary recipe applied on all eleven tags after moving the picker and Settings import, narrowing the trigger change and extracting the chat tests.

| Release prefix | Nightly suffixes checked |
| --- | --- |
| `v0.1.18-nightly.20261220.` | 6504, 6517, 6533, 6546 |
| `v0.1.18-nightly.20261221.` | 6559, 6574, 6587 |
| `v0.1.18-nightly.20261222.` | 6600, 6614, [6640][thin-target] |

The 6504 patch covered 16 existing implementation files, 11 translation catalogs, three test files, the generated route tree and two dependency files. Twelve connector files were copied in. The trial used 31 patched files, a separate trigger edit and 13 connector files. The value was avoiding conflicts and owning the tests. The trial still touched the same number of implementation files. It did not install dependencies, type-check, build or run the revised frontend. Reconstruct it from FE-03 before relying on it.

**December 23, 2026.** Harpreet requested a development plan and preservation of newer changes. Codex rechecked the sources, release records and open contributions. Captains has changed since the trial. Its [current installer][thin-captains] filters dependencies and allows an older frontend. The implementation retains our exact-version policy.

### References

- [Connector main at review][thin-main], [earlier integration results](#implementation-results), [release history](#progress-and-decisions) and [source archive policy](scripts/check-release.py).
- [T3 desktop guide][thin-guide], [6504 development guide][thin-dev], [desktop plugin][thin-plugin], [desktop folder watcher][thin-watcher] and [context schema][thin-records].
- [Captains at the December 22 comparison](https://github.com/SoulSniper-V2/captains/blob/b46a8c34296f6d3b4403e7816d583cbe12f1ce39/install.sh#L32-L66) and [the revised installer][thin-captains].

[thin-main]: https://github.com/harpreetchima/roam-chat-context/tree/ad434adfb8050db9001dc284d820d0bd41eaf02a
[thin-pr11]: https://github.com/harpreetchima/roam-chat-context/pull/11
[thin-pr9]: https://github.com/harpreetchima/roam-chat-context/pull/9
[thin-pr10]: https://github.com/harpreetchima/roam-chat-context/pull/10
[thin-pr8]: https://github.com/harpreetchima/roam-chat-context/pull/8
[thin-pr14]: https://github.com/harpreetchima/roam-chat-context/pull/14
[thin-pr15]: https://github.com/harpreetchima/roam-chat-context/pull/15
[thin-i12]: https://github.com/harpreetchima/roam-chat-context/issues/12
[thin-i13]: https://github.com/harpreetchima/roam-chat-context/issues/13
[thin-guide]: https://t3.codes/docs/custom-frontends
[thin-base]: https://github.com/pingdotgg/t3code/tree/67ee179b5bcfe8d8110bb62283f41c4f1304204d
[thin-target]: https://github.com/pingdotgg/t3code/tree/dae274ea78fb8dec8b156846eb5f3685ebf1001e
[thin-rules]: https://github.com/pingdotgg/t3code/blob/67ee179b5bcfe8d8110bb62283f41c4f1304204d/AGENTS.md
[thin-dev]: https://github.com/pingdotgg/t3code/blob/67ee179b5bcfe8d8110bb62283f41c4f1304204d/docs/operations/00_development.md#running-dev-servers
[thin-checks]: https://github.com/pingdotgg/t3code/blob/67ee179b5bcfe8d8110bb62283f41c4f1304204d/docs/operations/00_development.md#checks
[thin-runner]: https://github.com/pingdotgg/t3code/blob/67ee179b5bcfe8d8110bb62283f41c4f1304204d/scripts/dev-runner.ts#L3-L26
[thin-plugin]: https://github.com/pingdotgg/t3code/blob/67ee179b5bcfe8d8110bb62283f41c4f1304204d/apps/web/vite/desktopFrontend.ts#L48-L65
[thin-watcher]: https://github.com/pingdotgg/t3code/blob/67ee179b5bcfe8d8110bb62283f41c4f1304204d/apps/desktop/src/app/DesktopCustomFrontend.ts#L60-L102
[thin-records]: https://github.com/pingdotgg/t3code/blob/67ee179b5bcfe8d8110bb62283f41c4f1304204d/packages/contracts/src/composerContext.ts#L276-L310
[thin-dialog]: https://github.com/pingdotgg/t3code/blob/dae274ea78fb8dec8b156846eb5f3685ebf1001e/apps/web/src/components/chat/ChatComposer.tsx#L5561-L5572
[thin-captains]: https://github.com/SoulSniper-V2/captains/blob/6a129af62139f0116770d277aa47dd37b46b3a64/install.sh#L101-L138
[thin-older]: https://github.com/SoulSniper-V2/captains/blob/6a129af62139f0116770d277aa47dd37b46b3a64/install.sh#L114-L125

---

# Simpler T3 setup, encrypted Roam graphs and T3 v0.1.17 for Mac

Implemented and tested · Unreleased

Prepared by Codex · Updated December 19, 2026

[Implementation results](#implementation-results) · [Implementation specification](#implementation-specification) · [Released versions and verification history](#progress-and-decisions)

## Overview

**First-time setup.** After installing the connector and trusting the frontend in T3, choose **Connect this device** in **Settings → Roam Research**. Check the matching fingerprint and approve the request once. Enter a graph name and token. T3 detects **Roam Cloud** or **Roam Desktop** and explains where searches go before testing or saving.

**Disposition of [PR #7][pr7].** The integration retains [@salmonumbrella’s original commit][prrev] and adds the direct Desktop transport, connection labels, first-use approval and the v0.1.17 Mac port. The original PR used a proxy-sensitive transport, so the integration includes the direct routing fix.

## The problem

@salmonumbrella reported three failures at different points in setup.

| Where setup stops | What happens in 0.11.0 | What a user needs |
| --- | --- | --- |
| [Mac installation, #4][i4] | The installer rejects the signed v0.1.17 app before building. | A verified build for that exact version, including a safe upgrade for existing installations. |
| [Pairing, #5][i5] | Submitting `example` clears the field and shows “Roam is unavailable” before the helper receives anything. The reporter’s original input is unknown. | A way to distinguish a bad code from a stopped helper and know where to put the graph key. |
| [Graph connection, #6][i6] | The helper rejects a Local API Token during parsing. A hosted append-only token cannot read the graph. | A read-only route through Roam Desktop and guidance when the token, graph or app is wrong. |

Even when pairing works, the [0.11.0 instructions](https://github.com/harpreetchima/roam-chat-context/tree/v0.11.0#connect-a-graph) send users back to a terminal to run `./roam.sh connect` and copy 43 characters from a dialog. Both apps are on the same computer. The helper needs to know which T3 profile may manage connections and request searches. The Roam token separately grants access to a graph. The only details users should need to enter are the graph name and its token.

## Proposed solution

**Approve the profile once.** In Settings, choose **Connect this device**. The local helper opens a system dialog explaining what the profile will be allowed to do. Compare the fingerprint in both windows and choose **Allow** or **Cancel**. Nothing needs to be typed or copied. After approval, Settings shows **Add graph** or the existing graph list. Subsequent launches and upgrades reuse the authorization.

Keep **Use a pairing code instead** for recovery and older installations. Show the command and its ten-minute expiry only on that path. A rejected request stays disconnected until the user explicitly tries again. Opening Settings, starting the helper or checking for updates must never prompt on its own.

**Use one Add graph form.** Keep two input fields, **Graph name** and a masked **API token**, alongside the existing project access choice. As soon as the user pastes a recognizable token, show the detected connection below it. There is no Cloud/Desktop selector.

| Detected connection | Proposed explanation before testing | Label beside the saved graph |
| --- | --- | --- |
| **Roam Cloud** | Searches go to Roam’s servers. Roam can stay closed. | **Cloud** |
| **Roam Desktop** | Searches go to Roam Desktop on this computer. Encrypted graphs are supported. Keep the graph open and unlocked. | **Desktop** |

**Replace key** shows the proposed connection before the user saves it. The saved label changes only after a successful replacement. Keep the label visible even when the graph is unavailable, with the connection error shown separately. Reserve Roam’s names **API Token** and **Local API Token** for instructions on where to create each kind of token. Publish the encrypted-graph claim only after the live check passes.

**Explain what leaves the computer.** The label describes one graph. Every other graph enabled for that project can still receive the same typed search. For local-only searches, exclude Cloud connections from that project. T3 can retain queued and sent citations, and the selected context goes to the provider when the message runs. Explain this before saving a graph, alongside the [default that includes all current and future local projects](README.md#change-project-access).

**Match the installed Mac app.** Keep a short list of reviewed versions. Verify the installed app, build from its exact source and load only a matching frontend. Keeping both versions adds a second build and recovery test to each shared change.

## Alternatives considered

### How to authorize a T3 profile

| Approach | First use | What would justify shipping it |
| --- | --- | --- |
| Automatic authorization during installation | No additional interaction after trusting the frontend. | Prefer this if a supported interface can deliver authorization exclusively to the selected local profile, even when T3 starts later. The installer currently runs before the user selects a frontend. |
| **Native approval on first connection** | One confirmation, with a visual comparison if needed. | Test first. The helper must tie approval to the specific request shown in Settings. Both operating systems need a working dialog in the logged-in session. |
| Existing one-time code with better errors | Terminal command and manual transfer. | Retain for recovery. If neither alternative can identify the intended recipient safely, ship the #5 fixes and leave the broader goal open. |

### Graph access and Mac compatibility

A manual selector would require users to know which token they created and could conflict with the pasted value. Silent detection would hide where a search goes and why closing Roam affects some graphs. Showing the detected connection gives users that information without an extra decision.

| Approach | Effect for users | Maintenance and risk |
| --- | --- | --- |
| Improve instructions only | Users can recover from pairing mistakes. Encrypted reads and Mac v0.1.17 remain unavailable. | Lowest cost. A reasonable interim release if native checks are delayed. |
| Merge #7 unchanged and port only the newest Mac version | The local reader passes fixtures. Users on v0.1.16 would have to stay on the old connector. | Leaves proxy routing and generic errors unresolved. Replacing the pin can strand an existing installation. |
| **Revise #7 and support both exact Mac versions** | Existing projects keep their access. Users can choose a local credential and upgrade T3 independently. | Requires direct HTTP handling, a tested loader upgrade and two Mac test inventories. Revisit the older pin when support is deliberately retired. |

## Scope and limitations

Harpreet scoped this work to T3 Code. Defer [Tern #2][i2] and [Herdr #3][i3], including a shared picker CLI. Keep the [existing desktop, project and provider limits](README.md#before-you-start), Arch-family Linux nightlies and manual Mac updates. Limit protocol additions to local desktop enrollment and optional connection metadata in Settings. Preserve T3’s own **Trust and Use** confirmation. No Roam writes, automatic unlocking, additional platforms or changes to project defaults.

Target hosted graphs, including encrypted ones accessed through Desktop. Roam’s [offline graph type][local-client] requires a different request and potentially a different identity for the same graph name. Defer it unless the reported case requires it. Native checks require an Apple silicon Mac, its graphical session and the [documented build space and tools](SETUP.md#macos-on-apple-silicon).

## How implementation will proceed

1. **Prove the new setup flow.** Establish how one profile receives approval on each platform. Test with two profiles before making it the default. Improve the existing code flow independently so #5 can ship even if the new approach needs more work.
2. **Revise the local reader and Settings together.** Prove that the detected connection, saved label and actual destination agree for both token types. Test replacement and recovery without changing project permissions. Keep #6 open until the actual encrypted workflow passes.
3. **Port the Mac release in parallel.** Validate both app identities and both fresh and upgraded installations. Rebuild with the final shared changes before claiming combined support.

## Risks and unresolved questions

- **Approving the wrong request.** A generic “Allow T3?” dialog cannot tell someone which window initiated it. Require evidence that the helper and Settings refer to the same pending request. If the evidence is missing or the windows disagree, cancel. If another profile already has access, explain the effect of replacing it and require a separate, deliberate action.
- **Local trust.** A loopback address limits routing. It cannot prove which process owns the port. Use a dedicated read-only token and document the assumption of a trusted local account. Avoid opening apps, trying alternate endpoints or relaxing validation on failure.
- **Live evidence.** The author tested fixtures. A test graph must establish that read-only access supports both search and visibility queries while encrypted. If access is unavailable, leave that claim pending and release the independent fixes separately.
- **Release decision.** The maintainer decides whether to request revisions from the contributor or integrate their commit with follow-up fixes, preserving attribution. The PR currently says it closes #6. If a partial change lands early, arrange to keep the outstanding work visible before merging.

## What success looks like

After installation and frontend selection, a new user reaches **Add graph** with no terminal command, no copied code and at most one native approval. A returning user sees no prompt. Canceling grants no access. **Forget this device** revokes the profile and leaves saved graphs intact.

Users see the destination before the first request and can tell which saved graphs require Roam Desktop after restarting T3. Closing Roam Desktop leaves an unresolved citation in the draft. Reopening and unlocking restores search without pairing again. New searches and lookups exclude hidden notes and unauthorized graphs. No Desktop API request reaches a proxy, redirect target or cloud endpoint. Both reviewed Mac versions launch, reload and recover, and Linux hosted searches still work with Roam closed.

---

## Implementation specification

### Baseline at review

Reviewed `harpreetchima/roam-chat-context` on December 19, 2026 on `chima/review-issues-and-pr` at [main / v0.11.0, 4a27d45][mainrev]. [PR #1][pr1] established the Mac baseline and project defaults. [PR #7 at a0bfcd7][prrev] was open against that main revision. The review found no GitHub check runs or review comments on #7. Use [the repository checks](README.md#verify-a-change) and [T3’s contributor guidance][t3rules] for disposable profiles, scoped checks and unchanged origins.

#### Review evidence

| Finding | Evidence and implication |
| --- | --- |
| **Hold #7 for direct routing** | The [PR reader][reader] was tested against two loopback fixtures on Linux (Node 26.13.1) and macOS (Node 25.9.0). With proxy mode off, only the destination received the POST. With `NODE_USE_ENV_PROXY=1`, `HTTP_PROXY` pointing to the second fixture and empty `NO_PROXY`, only the test proxy received it. The Mac run confirmed receipt of the synthetic bearer header and query. Excluding loopback explicitly on Mac restored direct delivery. [Node’s proxy settings][nodeproxy] explain why URL checks and redirect refusal alone are insufficient. |
| **Complete #6** | The PR changes the helper, tests, release scanner and guides. [Settings][settings] is unchanged. In synthetic responses, `WRONG_GRAPH_TYPE` (401) and `INSUFFICIENT_SCOPE` (403) both became `reauthorize`. `VERSION_MISMATCH` became `backend` on both HTTP 400 and 200. The user cannot tell which action to take. |
| **Preserve the contribution** | On both Linux and Mac, 15 helper, 18 updater and 12 installation/platform tests passed. The committed archive audit passed for 64 files on each. The [new tests][localtests] exercise test/save/reload, search, resolution and redirect refusal. Their simulated query checks the presence of visibility clauses and supplies filtered rows. It cannot demonstrate Roam’s actual filtering. |
| **Recover pairing locally** | Calling [`importSecret`](helper/wire.ts) with `example` reproduced `Invalid device key`. [`authorize`](frontend/roam/transport.ts) imports the input before calling RPC. The Settings fallback misclassifies it. |
| **Preserve upgrades** | In a temporary directory I generated the 0.11.0 Mac loader and simulated changing only the stable tag. [`initialize`](updates/publish.py) refused the changed loader and left it intact. [Ledger loading](updates/nightly.py) also validates every recorded tag, so dropping the old tag could reject saved jobs. |

#### What the desktop can do today

The [Linux installer](install.sh) and [Mac installer](updates/mac_cli.py) start the helper before the user selects a [custom frontend][t3front]. The [v0.1.16][bridge16], [v0.1.17][bridge17] and [nightly 6373][bridge6373] desktop interfaces expose local environment information and T3 credentials. I found no dedicated way for this installer to deliver a connector credential to one selected profile. The [preload implementation][preload17] exposes the desktop interface to the frontend. Keep T3’s own environment credentials private to T3.

Today [the helper](helper/service.ts) issues a private one-time secret on request. [The listener](helper/listener.ts) consumes it to authorize one profile, writes the replacement identity and clears existing tickets. [The frontend](frontend/roam/transport.ts) then stores its identity in IndexedDB. A failure between those writes can leave the new profile without a usable credential. Test that boundary before enabling a new enrollment path.

### Architecture and contracts

- **Desktop ↔ helper.** Change only how initial approval is obtained. Preserve [v2 identity, management, project tickets and revocation](helper/listener.ts), the shared [wire module](helper/wire.ts) and [access policy](helper/access.ts). Both setup paths must leave the same usable profile. Keep graph tokens in the masked form during entry and in Keychain or Secret Service after save. No token, raw response or snippet belongs in catalog metadata, errors, logs or snapshots.
- **Helper ↔ Roam.** Keep [`openCatalog`](helper/catalog.ts) as the authorization and persistence boundary. Reuse #7’s [`connectGraph` and `graphReader`][reader] behind `Graph.search` and `Graph.resolve`. The helper chooses the adapter from the validated token on test, save and keyring reload. The UI label never controls routing. Keep one entry per graph name and support existing v2 catalogs without a bulk migration.
- **Search ↔ send.** [Search and lookup](frontend/roam/client.ts) can query multiple authorized graphs. Preserve explicit selection for ambiguity or partial failure. [Snapshots](frontend/roam/references.ts) bind the selected graph ID and UID. Block citations include resolved text. Pages carry the title and identifiers. Losing access blocks new reads and leaves prior snapshots intact.
- **Build ↔ desktop.** [Source composition](updates/source.py) combines pinned patches and shared files. [Build verification](updates/build.py), [publication](updates/publish.py) and the [loader](updates/loader.js) must agree on the exact tag. Keep the Linux nightly guard and the manual macOS channel separate.

### Implementation sequence

The steps below are proposed. Begin code changes only when implementation is requested. Recheck the base and PR head before applying these findings. The pairing and Mac changes may proceed independently of #7.

#### T3-01 · First connection without copying a code and recovery for #5

**T3-01A · Choose the authorization path.** Before changing production behavior, use two disposable T3 profiles, an in-memory vault and the [Electron fixture](checks/profile.ts). Test the following separately on Apple silicon and Linux.

1. Check whether installation can securely hand a single-use authorization to the particular profile that selects the verified frontend. Test with T3 closed during installation and with two windows open. Rule out automatic authorization if it depends on editing T3’s profile database, embedding secrets in frontend files, passing secrets through URLs, clipboard, logs or arguments, or accepting the first client to connect.
2. Test helper-owned approval from the actual login service. Reuse the [Linux Zenity](roam.sh) and [Mac AppleScript](updates/mac_cli.py) patterns. Today those dialogs run from the command line. Verify display, focus, cancellation and timeout from systemd and launchd. Keep the choice with the helper. A renderer-supplied “approved” flag, localhost address, user agent or origin alone is insufficient.
3. Document the selected mechanism, its trust assumptions and the results here before enabling it. Use a supported private handoff or an established, reviewed device-pairing implementation that binds the native confirmation to the requesting profile and authenticates the helper to it. If the exchange provides a comparison phrase, make it readable in both windows and accessible to screen readers. Never use it as the credential. If neither path passes, retain T3-01C and record the missing capability.

**T3-01B · Implement the proven path after T3-01A.** For the native option, coordinate [Settings][settings], [transport](frontend/roam/transport.ts), [service](helper/service.ts) and [listener](helper/listener.ts). Keep enrollment separate from graph setup. Preserve the existing `/v2/hello` response and use an optional capability check for the new path. Older helpers and frontends must retain the working code path.

| State or event | Required behavior |
| --- | --- |
| Settings opens | Restore a valid profile silently. Otherwise offer **Connect this device** and manual recovery. Do not start enrollment on page load or on a failed read. |
| User starts a connection | Permit one short-lived request per helper. Tie it to the initiating profile and helper instance. Reject competing requests, limit repeat prompts and expose no graph metadata or management access while pending. |
| Helper asks for approval | Explain that the profile can manage connections and search permitted graphs. Default to **Cancel**. If another profile is paired, require explicit replacement or direct the user to deliberate manual recovery. |
| Approved | Deliver the new identity only to the approved requester. Stage its non-extractable key in IndexedDB and confirm possession before replacing a working profile. Commit once, invalidate old tickets on replacement, then load the catalog. Reconcile a lost final reply using the saved identity. |
| Denied, canceled, expired, disconnected or restarted before commit | Discard pending authorization, reject late replies and preserve existing access. Show a retry or manual option. Never silently switch to another enrollment method. |
| User forgets this device | Revoke the identity, tickets and pending attempts, clear the local profile and prevent automatic re-enrollment. Keep catalog entries, grants and vault slots. |

Update [installer output](install.sh), [Mac setup](updates/mac_cli.py), [README](README.md#connect-a-graph) and [recovery instructions](SETUP.md#check-a-connection-without-sending-a-message) together. Keep `--check`, `--prepare-only`, scheduled updates and reinstalls free of prompts and enrollment side effects.

**T3-01C · Fix manual recovery independently.** Keep [#5][i5] deliverable regardless of the T3-01A outcome. Offer `./roam.sh connect` as an explicit fallback and explain that successful pairing replaces any previous profile.

In [transport](frontend/roam/transport.ts), distinguish malformed **user input** before RPC using the trimmed 43-character base64url shape shared with `importSecret`. Scope the new error to enrollment. Avoid catching imports of the returned device secret or saved session credentials as typing mistakes.

In [Settings][settings], keep the field masked, clear the attempted secret, restore keyboard focus and announce the error. Keep directions visible while retrying.

| Condition | Intended response |
| --- | --- |
| Malformed code or pasted API token | “Run `./roam.sh connect` in the connector checkout. Enter the one-time code here. Use your graph token in Add graph after pairing.” No network request on submit. |
| Well-formed code rejected during enrollment | “This code is invalid or expired. Run `./roam.sh connect` again and use the new code within ten minutes.” A rejection cannot identify the exact cause. |
| Helper unreachable or timed out | “Check `./roam.sh status` in the connector checkout, then reconnect.” Keep storage failures and previously paired device errors distinct. |

Extend [packaged Settings checks](checks/settings.cjs) and [helper tests](helper/catalog.test.ts) with malformed, replaced, spent and expired codes, failed transport and a successful retry. Simulate expiration using a controlled clock. Check that an unsuccessful attempt does not displace the working profile. For **all** Settings changes, use translatable strings, refresh additive translations for every applicable [patch](patches/) and update reviewed digests. Verify keyboard submission, alert text, no secret echo and `vp run i18n:check` through [the existing runner](checks/verify.sh).

#### T3-02 · Direct local reads · #7 and #6

Start with the [reviewed PR commit][prrev]. First add the two-listener regression from the review table to [the local tests][localtests]. Run isolated Node processes so startup proxy settings take effect. Check proxy mode off, proxy mode on with no exclusions, and proxy mode on with a loopback exclusion. Only the destination fixture may receive calls in all three cases. Users should not have to configure `NO_PROXY` to protect a Desktop token.

1. Retain strict graph-name and token validation, optional Bearer normalization and rejection of unknown formats before I/O. Keep hosted HTTPS and its narrow peer-redirect rules unchanged.
2. Use a dedicated direct transport for Desktop, for example `node:http.request` with an explicit private `http.Agent` without proxy configuration. Keep a numeric `127.0.0.1` host, POST to `/api/<graph>`, disallow redirects and propagate cancellation. Never alter global proxy settings. Accept only an integer port from 1 through 65535 in `~/.roam-local-api.json`. Use 3333 only for a missing file. Reject unreadable or malformed configuration. Never retry through another transport.
3. Match the [official client][local-client] and [version contract][api-types]. Send `expectedApiVersion` of `1.1.5` for API 1.1. Use [`data.ai.search`][roam-search] with the requested scope, no path, depth zero and at most 12 candidates. Keep only unique valid UIDs in rank order. Resolve via [`q`][roam-q] with the query and one array of targets. Preserve the [existing visibility predicates](helper/roam.ts) for direct and ancestor tags, target checks, eight-hit cap and 200-character search previews. Never substitute snippets if a query fails.
4. Keep the [catalog transaction](helper/catalog.ts). Test writes nothing. Save re-verifies before changing slots. Replace preserves ID, grants and exclusions. On failure retain the old key and permissions. On success invalidate reads from the old revision and retry pending key cleanup separately.

**Pass when** proxy and redirect destinations see zero calls, including failures, and fixtures cover both token directions, persisted reload, locked vault, revocation during a read, stale tickets, missing/invalid port, timeout, invalid JSON, duplicate and unrelated rows. Assert no snippets or secrets in results or errors. Retain [hosted regression tests](helper/roam.test.ts) and the [PR’s archive scan][scanner] with positive and negative synthetic cases.

#### T3-03 · Automatic connection detection, saved labels and recovery · #6

**Preview the destination.** Build on T3-02. In [Settings][settings], use the same token format rules as [the catalog](helper/catalog.ts), including whitespace and optional Bearer normalization. Classify locally on input without making a request, storing the token in UI state or logging it. Keep only the detected kind. Empty, incomplete or unknown input clears the preview. Never guess Cloud. Editing either field clears prior verification. Show **Read access verified** only after a successful helper check for the current values. Detection alone cannot establish read permission or graph encryption.

**Persist the label.** On a verified save or replacement, commit the helper-derived `connection` value (`cloud` or `desktop`) with the new vault slot in the same [catalog transaction](helper/catalog.ts). Expose this optional field through the authenticated graph list and [`GraphInfo`](frontend/roam/transport.ts). Keep [project sessions and the browser cache](frontend/roam/client.ts) unchanged. A test of a proposed replacement, cancellation or failed save must leave the original label, credential and access policy intact.

**Handle older entries.** The current catalog stores no connection kind. For missing metadata, show **Test connection to identify** until the helper can classify the saved credential. Return the detected kind with a successful saved-graph test for display without writing the catalog. Persist it on the next successful save. Avoid reading every keyring entry just to render Settings.

**Explain failures.** In the local adapter, parse bounded error envelopes on success and failure HTTP statuses. Map only [known error codes][api-errors] to safe `Failure` values. The [listener](helper/listener.ts) already returns these inside the authenticated response. Keep unknown failures generic and never pass through backend messages.

| Signal | Settings action |
| --- | --- |
| Unsupported credential format | Ask for a complete Roam token and link to token creation instructions. Direct pairing codes to the pairing screen. |
| Wrong graph type, missing or rejected token | Check the graph name and show token creation instructions for the detected connection when known. |
| Insufficient scope | Explain that search requires read access and [append-only tokens](https://roamdocs.fyi/help/create-api-tokens) cannot search. A generic denial alone does not prove the scope. |
| Desktop unreachable or graph unavailable | Ask the user to open Roam Desktop, open and unlock the graph, then retry. Distinguish bad port configuration, incompatible API versions and rate limits. |

Update [setup](SETUP.md#check-a-connection-without-sending-a-message) and [connection instructions](README.md#connect-a-graph) with both token creation paths under Roam’s **Settings → Graph**. Use **API Token** for Cloud and **Local API Token** for Desktop. Recommend read-only access. Use the same Cloud and Desktop wording in Settings, help and troubleshooting.

**Pass when** [Settings tests](checks/settings.cjs) use the new **API token** field label and cover both formats, edits, malformed input, canceled and failed replacements, successful switches in both directions, legacy entries and restart. Verify zero requests on paste, accessible text labels independent of color, and a successful retry without re-pairing. The current packaged test injects `demo`. Also use the real adapters against isolated fixtures to verify that the request destination matches the preview and saved label.

#### T3-04 · Exact Mac builds and upgrades · #4

Independent of T3-01 through T3-03. I checked the [release metadata][releaseapi], [source tag][t3release] and official arm64 ZIP on Linux. The plist reports `com.t3tools.t3code` and `0.1.17`. The packaged commit prefix is `7d83e0cad934`. A second download on Apple silicon confirmed both digests below.

**Native result for [#4][i4].** The installed v0.1.16 app and a temporary copy of v0.1.17 both passed strict signature verification for T3 Tools, Inc. (team `ARK85ZXQ4Z`) and Gatekeeper’s notarized Developer ID assessment. The isolated bundled CLI printed `t3 v0.1.17`. Pointing the [0.11.0 verifier](updates/macos.py) at that copy reproduced the version rejection in #4. Testing the connector inside v0.1.17 still requires the port below.

| Input | Verified value |
| --- | --- |
| v0.1.17 source | `7d83e0cad934e53da313b1e4e410695d9706669d` |
| `T3-Code-0.1.17-arm64.zip` SHA-256 | `2cf1599e22c948f8c1a75cb3776fbb6b9f08c648ab62803cba1afc6e503e80b1` |
| `Contents/Resources/app.asar` SHA-256 | `280cb2c7a63eebd83b0441c6270e982696ed578c82851b4ad4588f647a968dec` |

1. **Select by installed version.** Replace single-stable assumptions in [source](updates/source.py), [Mac validation](updates/macos.py), [installer](updates/mac_cli.py) and [release selection](updates/nightly.py) with per-tag pins. Bind source, archive, recipe and test expectations to the same tag. Reject mismatched architecture, publisher, Gatekeeper result, app path, release metadata, CLI, archive or source. Retain v0.1.16’s 6145 recipe and extra Settings import. Keep both tags readable in existing ledgers. Prepare only the installed Mac version.
2. **Review the port.** I reproduced four conflicts by running `source.apply` with the [6360 recipe][basepatch] on a disposable v0.1.17 checkout containing both tags. Derive a reviewed v0.1.17 patch from that recipe. Add only `jose@6.3.1` to the web dependency and lock importer, retaining upstream dependency choices. Combine Roam inline rendering with the existing provider import in `TimelineUserMessageRow.tsx`. Extend the trigger types in [composer-logic.ts][composer] while retaining `/fork`. Stable already imports `useAtomValue`. Keep path, digest, route generation, lockfile and reverse-apply checks.
3. **Adapt the shared test at composition time.** [The current import](frontend/roam/references.test.ts) exists on v0.1.16, 6145 and 6360. On v0.1.17 use [`@t3tools/client-runtime/composer-editor/mentions`][mentions]. Guard the one substitution by verified source layout and fail on an unknown layout. Keep a single test body and fingerprint the transformation. A global replacement breaks the older targets.
4. **Handle the existing loader.** Generate the exact Mac allowlist in [publication](updates/publish.py). During an explicit upgrade, accept only the known 0.11.0 Mac loader bytes or the new reviewed bytes in managed staging and live folders. Verify the existing entry and ownership first. Replace the old loader atomically only after the new build passes. Preserve v0.1.16 pointers. Unexpected contents must stop the upgrade with a recovery message. Keep Linux loader bytes unchanged.
5. **Require evidence by tag.** Pass the tag to [`build.evidence`](updates/build.py) during build and [receipt recheck](updates/nightly.py). Keep v0.1.16’s 262-test baseline. The contributor reports 310 tests across 12 files for v0.1.17, with 21 queued-edit, 28 ChatView and 110 ChatMarkdown tests. Reproduce those counts before pinning them. Review deliberate test additions per version. Require the new helper cases in the verification log so the current minimum of 12 cannot hide their omission.

**Pass when** [Mac fixtures](tests/test_macos.py) and [updater tests](updates/test_updates.py) reject swapped pins, stale receipts, an unknown loader, wrong-channel entries and incomplete suites. Exercise clean installs and a 0.11.0 upgrade, including interruption and retry. Verify both signed apps in separate native runs, the bundled CLI, Settings, pairing, launch, reload, same-tag rollback and bundled recovery. A new version must never load the earlier version’s assets.

#### T3-05 · Release verification and disposition

Run for each proposed release after its included steps. Add the verified combinations and limitations to [README](README.md), [SETUP](SETUP.md) and [the changelog](CHANGELOG.md). Record the source revision, exact desktop, test totals, failures and redacted results below. Keep contributor reports separate from reproduced results. Recommend closing each issue only against its own acceptance criteria. A maintainer decides on review submission, merging and release.

### Verification strategy

**Quick checks.** From a disposable connector checkout with [prerequisites](README.md#before-you-start), use the [repository commands](README.md#verify-a-change). The following Linux sequence was run on #7. On Mac substitute `./.venv/bin/python3` for `/usr/bin/python3`.

```bash
npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm test
/usr/bin/python3 -B -m unittest discover -s updates
/usr/bin/python3 -B -m unittest discover -s tests
/usr/bin/python3 -B scripts/check-release.py
```

The archive command checks committed content. Use `--staged` for indexed changes. These checks do not launch a packaged desktop.

**First connection.** Extend [the listener tests](helper/catalog.test.ts), [profile fixture](checks/profile.cjs) and [Settings checks](checks/settings.cjs). Verify that only the approved profile can list graphs or request a project ticket. Cover two simultaneous clients, a mismatch, denial, expiry, replay, helper restart, a failed IndexedDB write, a lost reply, replacement and forgetting. Test old/new frontend and helper combinations. Assert zero changes to graph grants, exclusions and saved keys. Check keyboard-only approval, screen-reader labels, Escape, focus return and no repeated prompts.

The [packaged runner](updates/loader-test.cjs) exercises Settings on both Mac and Linux using an isolated fixture. A simulated response cannot prove a real service can display a dialog. Verify the actual prompt separately in a disposable graphical login on each platform, including loss of the graphical session. Never relax the build sandbox to reach a live service.

**Integration.** In a fresh test account, run the existing sequence below for each app. Keep normal services, keyrings, XDG paths and profiles separate. A temporary home alone does not isolate a user service manager.

```bash
./install.sh --check
./install.sh --prepare-only
./nightly.sh status
```

- Inspect [frontend verification](checks/verify.sh), [six provider replays](checks/RoamContext.integration.test.ts) and [packaged checks](updates/loader-test.cjs). Require a ready staged build with no activation. Run the two Mac versions and Linux 6373, then check both earlier patch bases for shared import and translation regressions.
- Exercise mixed local and hosted results, ambiguous references, failed graph selection, cancellation, fast typing and stale replies. Keep the existing two-character minimum, 10-second read and 28-second management timeouts. For one nonempty search expect one candidate request and at most one batched visibility query per graph. Verify both providers’ ordinary, queued and steered contexts without live model requests.
- **Encrypted smoke test.** With permission for a dedicated encrypted test graph, enter a read-only Local API Token in Settings. Test, save, restart and look up known harmless page and block fixtures. Include direct and inherited `.rm-hide` and `.rm-private` cases, pasted references and an excluded project. Close or lock the graph and verify no silent substitution or lost draft. Reopen and retry. Confirm the same checks for a hosted control with Desktop closed. Record outcomes and versions only. Keep real keys, searches and private note text out of evidence.

### Deployment and recovery

Roll out the new profile approval flow only on platforms that passed T3-01A and T3-01B. Preserve existing v2 profiles across the upgrade. If approval fails after release, disable the new option, expire outstanding attempts and use the existing manual flow for unpaired profiles. Verify that an already paired profile can still list its graphs after rolling back. Never prompt a working profile to reconnect merely because the software version changed.

Ship verified changes independently. Before an authorized installation, save drafts and retain the prior verified build. Update the helper and frontend from the same checkout with `./install.sh`. Check `./roam.sh status`, [verify the live selection](SETUP.md#manual-checks-and-recovery-on-the-mac) and test the actual window. For the proposed port use `./nightly.sh verify-live v0.1.17` after activation. Keep Mac updates manual.

If launch fails, use **View → Restore Bundled Frontend**. Use `./nightly.sh rollback <exact-tag>` only with a verified previous build for that tag. Verify that the intended version reloads, pairing survives and project exclusions still apply. Frontend rollback alone leaves the helper installed. An older helper cannot use local tokens. Keep those graphs unavailable until a compatible helper is restored. Never retry their credentials against the hosted API, reset grants, delete keyring entries or downgrade T3 as a recovery shortcut.

### Implementation results

**December 19, 2026 · Local candidate.** Git source tree `6d4d1572d5a55265ed3561fa9155c276021fd5dd` before final documentation, based on [a0bfcd7][prrev]. All builds used disposable profiles. Neither a live T3 profile nor an installed helper was changed.

**Approval and recovery (#5).** The installer cannot identify the eventual frontend profile. On a connection initiated in Settings, T3 reads a public key and startup identifier from the local account’s `~/.local/state/roam-chat-context/approval.json` through the authenticated local file API. The helper publishes this descriptor only after binding its port. The private key stays in memory. Settings uses `jose` to encrypt a one-use reply key for this helper instance. Both windows display the first 12 hexadecimal digits of the request’s SHA-256 digest. This fingerprint identifies the pending request and grants no access by itself.

Only the holder of the reply key can open the provisional identity. Settings stores its non-extractable key in IndexedDB before confirming possession. The helper accepts one attempt at a time, rejects repeated requests and expires unconfirmed access after 15 seconds. A restart invalidates the pending exchange. A disconnected client can recover a committed identity after losing the confirmation reply. An existing paired helper requires deliberate manual replacement. The design trusts the local account, T3’s local environment and a user comparing both displays. A custom helper state location can require manual pairing.

**Linux verification.** On Arch x86-64 with Node 26.13.1, the temporary systemd user service test exercised the actual Zenity dialog on an isolated X display. Escape and default Enter canceled, selecting Allow worked, an absent display failed closed and an untouched dialog timed out after 60 seconds. Disposable Electron checks covered profile storage failure, approval, lost confirmation, manual enrollment, restart and forgetting. The packaged T3 test uses a simulated approval callback and checks the displayed fingerprint. It exercises malformed input, expiry, replacement in both directions, saved labels, project access and manual recovery.

| T3 source | Web tests passed on Linux | Additional checks |
| --- | ---: | --- |
| v0.1.16 | 262 | Stable source and test inventory |
| v0.1.17 | 310 | Stable source and test inventory |
| Nightly 6145 | 266 | Earlier patch base |
| Nightly 6360 | 308 | Later patch base |
| Nightly 6373 | 309 | Full prepare-only build, packaged launch and reload, Settings, rollback and bundled recovery |

All five runs passed 23 helper tests, six provider replays, five profile checks, scoped and web type checks, translation verification, production builds and the 44-file patch checks. The Desktop proxy regression failed against the submitted reader and passed with the dedicated HTTP agent. Separate checks passed for 19 updater tests, 16 installation and platform tests, the 68-file archive and both accepted and rejected scanner fixtures. The updater tests include both signed-release pin sets, mixed-channel rejection, legacy loader checksum and ownership checks, an interrupted migration and successful retry.

**Apple silicon (#4).** The first v0.1.17 packaged run reached the replacement check and timed out waiting for the outer Settings dialog to close. Waiting for the token field to disappear corrected the test and passed on the same compiled artifact. Native builds from the corrected test snapshot `1edafe5a6aa13ab978faa263417eff902f9d3a58` passed on macOS 26.7.1 arm64 using Node 25.9.0, Python 3.11.15 and PyYAML 6.0.3. The installed v0.1.16 and a separate signed arm64 v0.1.17 copy each passed app identity, Gatekeeper, bundled CLI, offline checks, packaged Settings, launch, reload, same-version rollback and bundled fallback. The approval AppleScript compiled without displaying a dialog. These runs covered 21 helper tests and four profile phases, before adding the storage-failure check and final enrollment guards.

**Final native verification.** Both signed Apple silicon apps reached `ready` with automatic activation off using tree `a38bfe337050e070f632836c76479cdfcb502e55`. Its implementation and checks match the Linux candidate. Both passed 23 helper tests, five profile phases including storage failure, six provider replays, the version-specific web suites (310 for v0.1.17 and 262 for v0.1.16), and all three packaged scenarios. The staged manifests verified 2,035 and 2,038 files respectively. Native build times were 9m 32s and 5m 38s. The test account reported upstream Node version warnings and initially had limited space. Neither issue required bypassing a check. The final run also rejected eight unsafe loader configurations and fourteen incomplete or mismatched verification logs.

**Live encrypted graph (#6).** The Linux helper used a temporary read-only Local API Token for a dedicated encrypted hosted graph in Roam Desktop 0.0.43. The user authorized one synthetic page. It contained one visible block, two directly tagged blocks and a child under each of the two tags, `.rm-hide` and `.rm-private`. Test wrote no credentials. Save and catalog reopen used a disposable directory and in-memory vault. The excluded project saw no graph. Search returned one page and only the visible block. Both resolved by UID, and the page resolved by title. While the graph was locked the helper returned `desktop-unavailable`. Unlocking restored the same results. Revoking the temporary token produced `desktop-token`. The sample page remains in the test graph. The connector performed only reads.

**Boundaries.** The live graph check exercised the helper separately from packaged T3. It did not send a model request or use a real keyring. Testing a live Cloud graph, typed hidden UIDs in the packaged composer and the macOS login-service dialog remains separate from the fixture evidence. The build was staged without activation.

### Planning history before implementation

**December 19, 2026 · Connection labels.** Harpreet chose one form with automatic detection, a plain-language explanation before testing, and **Cloud** or **Desktop** beside each saved graph. The optional catalog field and handling of older entries are Codex’s proposed implementation. [PR #7][pr7] supplies token-based routing. The Settings work remains proposed.

**December 19, 2026 · Setup revision.** Harpreet asked to explore eliminating manual code entry. This supersedes the earlier proposal to keep the code as the normal first step. The [#5][i5] reporter asked for clearer errors. Those remain a separate recovery fix. Codex reviewed the three desktop interfaces above and recommends testing native approval first. Neither automatic handoff nor native approval has been implemented or verified. When implementation is authorized, start with T3-01A.

**December 19, 2026 · Apple silicon verification.** Codex tested on macOS 26.7.1 arm64 with Node 25.9.0, Python 3.11.15 and PyYAML 6.0.3. The installed T3 v0.1.16 passed the verifier and `./install.sh --check` from the [existing installation checkout at a98f722](https://github.com/harpreetchima/roam-chat-context/commit/a98f7222ef6eb8daf622b7f7134c7e5ceb548b5d).

The unchanged [PR #7 head][prrev] completed the [sandboxed build](updates/build.py) against [T3 v0.1.16](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff) in 435 seconds. All 262 web tests across 12 files, six provider replays and four disposable Electron enrollment and restore checks passed. Both production builds, scoped checks, web type checking, translations and checks on all 43 changed paths passed. The upstream Node 26.14.0 requirement produced a warning on this machine.

The run used synthetic data and left the installed app and live profile unchanged. It did not exercise the packaged T3 GUI, real Keychain, live encrypted graph or a model request. The v0.1.17 evidence covers app identity, CLI and the existing version rejection. The 310-test result remains the contributor’s report.

**December 19, 2026.** Codex reviewed issues #2–#6 and both PRs (#1 previously merged, #7 open). At review time, T3-01 through T3-05 were proposed. Harpreet chose the T3-only scope. Retaining both Mac versions and deferring offline graphs are recommendations. The implementation retained the contribution and added the follow-up changes in this repository.

### References

- [Contributor’s Mac port notes][i4], [pairing report][i5], [local access request][i6] and [submitted diff][prdiff].
- Roam Research’s [Desktop transport][local-client], [types and compatibility][api-types], [search][roam-search] and [Datalog inputs][roam-q], inspected at `034ec38`.
- [T3 Code v0.1.17][t3release], [custom frontend and recovery instructions][t3front] and [Node HTTP proxy configuration][nodeproxy].
- [Electron guidance for exposing narrow desktop APIs](https://www.electronjs.org/docs/latest/tutorial/context-isolation#security-considerations), [IPC sender validation](https://www.electronjs.org/docs/latest/tutorial/security#17-validate-the-sender-of-all-ipc-messages) and [Apple dialog controls and timeout](https://developer.apple.com/library/archive/documentation/LanguagesUtilities/Conceptual/MacAutomationScriptingGuide/DisplayDialogsandAlerts.html). Inspect Linux dialog options with `zenity --help-question`.

[bridge16]: https://github.com/pingdotgg/t3code/blob/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff/packages/contracts/src/ipc.ts#L1126-L1295
[bridge17]: https://github.com/pingdotgg/t3code/blob/7d83e0cad934e53da313b1e4e410695d9706669d/packages/contracts/src/ipc.ts#L1131-L1301
[bridge6373]: https://github.com/pingdotgg/t3code/blob/a00766079a851f2a9b28d388725d9541cdad1c82/packages/contracts/src/ipc.ts#L1129-L1299
[preload17]: https://github.com/pingdotgg/t3code/blob/7d83e0cad934e53da313b1e4e410695d9706669d/apps/desktop/src/preload.ts#L111-L180
[i2]: https://github.com/harpreetchima/roam-chat-context/issues/2
[i3]: https://github.com/harpreetchima/roam-chat-context/issues/3
[i4]: https://github.com/harpreetchima/roam-chat-context/issues/4
[i5]: https://github.com/harpreetchima/roam-chat-context/issues/5
[i6]: https://github.com/harpreetchima/roam-chat-context/issues/6
[pr1]: https://github.com/harpreetchima/roam-chat-context/pull/1
[pr7]: https://github.com/harpreetchima/roam-chat-context/pull/7
[prdiff]: https://github.com/harpreetchima/roam-chat-context/pull/7/files
[mainrev]: https://github.com/harpreetchima/roam-chat-context/tree/4a27d45be63227a2018a170060236c62eb99969a
[prrev]: https://github.com/harpreetchima/roam-chat-context/commit/a0bfcd70e3341988b0ac7e1672228c0e47946022
[reader]: https://github.com/harpreetchima/roam-chat-context/blob/a0bfcd70e3341988b0ac7e1672228c0e47946022/helper/roam.ts#L109-L233
[localtests]: https://github.com/harpreetchima/roam-chat-context/blob/a0bfcd70e3341988b0ac7e1672228c0e47946022/helper/local.test.ts
[scanner]: https://github.com/harpreetchima/roam-chat-context/blob/a0bfcd70e3341988b0ac7e1672228c0e47946022/scripts/check-release.py
[settings]: frontend/components/settings/RoamSettings.tsx
[basepatch]: patches/t3code-v0.1.17-nightly.20261217.6360-settings.1.patch
[local-client]: https://github.com/Roam-Research/roam-tools/blob/034ec38852d96866d6dda45874b3f4bb82f77d60/packages/local/src/client.ts#L283-L310
[api-types]: https://github.com/Roam-Research/roam-tools/blob/034ec38852d96866d6dda45874b3f4bb82f77d60/packages/core/src/types.ts#L241-L251
[api-errors]: https://github.com/Roam-Research/roam-tools/blob/034ec38852d96866d6dda45874b3f4bb82f77d60/packages/core/src/types.ts#L157-L191
[roam-search]: https://github.com/Roam-Research/roam-tools/blob/034ec38852d96866d6dda45874b3f4bb82f77d60/packages/core/src/operations/search.ts#L110-L127
[roam-q]: https://github.com/Roam-Research/roam-tools/blob/034ec38852d96866d6dda45874b3f4bb82f77d60/packages/core/src/operations/datalog.ts#L17-L25
[nodeproxy]: https://nodejs.org/api/http.html#built-in-proxy-support
[t3release]: https://github.com/pingdotgg/t3code/releases/tag/v0.1.17
[releaseapi]: https://api.github.com/repos/pingdotgg/t3code/releases/tags/v0.1.17
[t3rules]: https://github.com/pingdotgg/t3code/blob/7d83e0cad934e53da313b1e4e410695d9706669d/AGENTS.md
[t3front]: https://github.com/pingdotgg/t3code/blob/7d83e0cad934e53da313b1e4e410695d9706669d/docs/user/custom-frontends.md
[composer]: https://github.com/pingdotgg/t3code/blob/7d83e0cad934e53da313b1e4e410695d9706669d/apps/web/src/composer-logic.ts#L14-L31
[mentions]: https://github.com/pingdotgg/t3code/blob/7d83e0cad934e53da313b1e4e410695d9706669d/packages/client-runtime/src/composerEditor/mentions.ts#L242

---

# Sharing Roam Chat Context as an independent source repository

Completed · Local source distribution verified December 17, 2026

Prepared by Codex · Updated December 19, 2026

## Overview

Roam Chat Context connects a local desktop coding chat to hosted Roam Research graphs. The first distribution targets Arch-family Linux on x86-64 with systemd. It was tested on Omarchy. Users keep the official T3 Code desktop and build a matching custom frontend locally. A source repository can deliver this without publishing a complete desktop fork or asking users for access to a maintainer’s account.

## The problem

The private pilot proved page and block completion, source selection, block text in model context and inline responses. It also depended on preloaded developer tools, historical launchers and machine-specific paths. Publishing the working directory would expose personal setup details. It would leave a new user without a reproducible build.

Both reviewed patches changed 42 paths. Ten were new files with identical contents on the two releases. Keeping these files inside two diffs makes ordinary frontend changes hard to review. The original desktop needed a matching build after upgrading from nightly 6145 to 6373.

## Proposed solution

Keep one copy of the new frontend source, reviewed integration patches for existing files, the loopback helper, tests and a configurable local builder. Fetch the exact upstream release into a disposable checkout. Preserve upstream changes when they can be merged and stop on uncertainty. Install from source with an explicit choice to enable daily checks. Build and smoke-test before enabling services. Keep access per project, require local approval to enroll a desktop and store keys in the desktop keyring. Use independent branding and label the integration unofficial.

## Alternatives considered

| Approach | Setup for users | Maintenance and distribution |
| --- | --- | --- |
| Publish the pilot unchanged | Assumes local tooling and account history | Small initial effort, poor reproducibility and privacy |
| Publish a full fork | Users still need compatible builds | More history and branding to maintain, useful if integration spreads outside the web client |
| Distribute prebuilt bundles | Fast installation | Publisher must manage build trust, branding, third-party notices and releases per desktop version |
| **Source plus patches** | Large first build, standard desktop afterward | Smaller reviews, local control, upstream changes can require manual ports |

Reconsider the patches if upstream offers equivalent supported extension points. T3’s [custom frontend interface][desktop] accepts a build folder.

## Scope and limitations

Include the Linux helper, desktop UI, verified local builds, setup, diagnostics, licensing and recovery. The original source uses MIT. The source package excludes installation data, private history, remote services, mobile clients and compiled assets. Service activation is an explicit local installation step. Local builds need Internet access, user namespaces, an unlocked Secret Service keyring for graph use and at least 10 GiB of free build space. Versions are exact. A new nightly may require dependency or source review.

## How implementation will proceed

1. Establish a clean source boundary and attribution before staging files.
2. Separate source from diffs and prove the original changes can be reproduced.
3. Make setup repeatable in an empty home. Keep activation separate from preparation.
4. Run the release through a disposable desktop. Inspect the exact Git tree and a clean export before handing it off.

## Risks and unresolved questions

A custom frontend can use desktop permissions. Explicit trust, code review and failure on mismatched artifacts matter even when checksums pass. Downloading dependencies requires network access. Limit that phase and run tests and application code offline. Upstream dependency policy and release metadata can change. Preserve a working version on failure. Keep private deployment records out of source history. Distribution of branded compiled assets needs separate review under the [trademark policy][marks].

## What success looks like

A source export contains no personal graph names, key material, workstation paths, compiled frontend or upstream checkout. A fresh install can prepare the installed nightly and exercise its real desktop shell without a developer cache or host profile. The original desktop stays usable. Scheduling is optional and its default time is 03:00 local. A user can return to bundled T3.

---

## Implementation specification

### Current state

The independent source tree starts on its own main branch. The previous implementation and deployment records remain separate. Entry points are the [first installation guide](README.md), [operating instructions](SETUP.md) and [source composition code](updates/source.py).

The reviewed upstream versions are [6145][early] and [6360][base]. Their pilot Settings diffs have SHA-256 digests `60cfa6dd91e602fb297b2d1f6b1c5653381ab4f76f463eff16800eda431f059f` and `f5200852d7193da639dacb19fb98094afa1d8d5e60f1204bbb69617dd0fa54aa`. The port target is [6373][target]. Follow upstream [engineering instructions][rules] for scoped checks, synthetic profiles, process ownership and unchanged origins.

### Architecture and contracts

- [Source integration](updates/source.py) owns tag pins, patch hashes, permitted paths and additive translation handling. Materialize connector-owned files only into absent, safe paths. Keep one canonical wire protocol module. The [builder](updates/build.py) fingerprints every relevant source and checks final output before [publication](updates/publish.py).
- [Settings helper](helper/service.ts) serves the authenticated version 2 protocol. [Catalog](helper/catalog.ts) manages per-project grants and keyring handles. Preserve legacy references, block snapshots, explicit ambiguity resolution and page titles without importing page contents.
- [Updater](updates/nightly.py) tracks discovery, verification, readiness and errors separately from [startup selection](updates/loader.js). Only a fully verified exact-tag artifact may become current. The desktop selects the running version. A failed launch tries a previous same-tag artifact, then native bundled recovery.
- [Installer](install.sh) owns prerequisite checks, pinned tooling and activation. Keep setup free of personal defaults. Detect conflicting services before changes. Configuration must persist for unattended checks and never pass secrets through command arguments.

### Implementation sequence

| ID | Change and dependency | Acceptance and verification |
| --- | --- | --- |
| R1 | Start a clean tree with an allowlist, MIT notices, private-file exclusions and public documentation. | Review all tracked paths and commit metadata. Preserve upstream notices. Never import pilot history or binary assets. |
| R2 | After R1, extract the ten new paths into source, reduce both patches and update source application and fingerprints. | Verify exact full-index diffs against both pilot hashes. Reject collisions, redirected paths, changed patches and source conflicts. |
| R3 | After R2, add local setup, prerequisite diagnostics, scheduled and manual operation, controlled activation and removal. | Exercise setup in a disposable home with locked packages and no sibling checkout. Verify generated units, default 03:00, custom time, invalid input, repeat use and refusal of existing unrelated units. |
| R4 | After R3, prepare a real port and inspect the release contents. | Require helper, provider replay, scoped types, localization, UI tests, production packaging, official desktop launch and reload. Verify rollback and publish guards, archive integrity and a clean working tree. Keep all output local. |

### Verification strategy

Run `node --test helper/*.test.ts` and `/usr/bin/python3 -B -m unittest discover -s updates`. The installer checks are `./install.sh --check` and `./install.sh --prepare-only`. Run the latter from an exported tree in an isolated home. Inspect private test logs for actual suite totals, time and disk use. The browser tests cover editor behavior, keyboard selection, Settings search, queue handling, chat rendering and translations. Provider replays verify context without a live message. Check that a missing release, bad digest or bad schedule cannot activate a candidate, and that packaging excludes secrets, caches and local documentation.

### Deployment and recovery

The user chooses when to install and trust the folder. Keep a verified installation available until the replacement passes. The frontend updater never upgrades T3 itself. Restore bundled T3 through the desktop menu if needed. Stop scheduled builds independently of the credential helper. Revoking keys and deleting data are separate decisions.

### Progress and decisions

**Roam Desktop links.** T3 filters custom URL schemes during Markdown sanitization and again in the desktop shell. The web patch records a validated graph name and UID as Markdown node data before sanitization. It leaves both URL policies intact. A trusted click or keyboard activation calls the paired helper, which validates both fields, builds the fixed `roam://#/app/<graph>/page/<uid>` destination and runs `gio open` on Linux or `open` on macOS without a shell. Navigation reads no graph content and grants no project access. Roam Desktop controls access to the destination. The additional Markdown parser change brings the patch to 33 upstream files plus 12 connector files.

**Linux Nightly 6504.** The [6504 patch](patches/t3code-v0.1.18-nightly.20261220.6504-settings.1.patch) targets [67ee179](https://github.com/pingdotgg/t3code/commit/67ee179b5bcfe8d8110bb62283f41c4f1304204d). It preserves the upstream `/fork` command, provider skill types, read-aloud offsets and workspace dependency versions. Reference tests use the shared composer mentions module. [Source selection](updates/source.py) keeps earlier builds on their previous baselines. A clean Linux preparation passed 313 web tests, 23 helper tests and six provider replays. The packaged AppImage loaded and reloaded the exact build, paired a disposable profile and checked project access with synthetic graphs.

**December 19, 2026 · [0.11.0](CHANGELOG.md).** [PR #1](https://github.com/harpreetchima/roam-chat-context/pull/1) records the verification results for Apple silicon with T3 stable v0.1.16 and Linux x86-64 with T3 Nightly 6373.

**Local project defaults.** The helper and desktop share [the project access check](helper/access.ts). A new graph defaults to one local environment and an initially empty exclusion list. Individual grants remain available when the default is off. Old catalogs without the new field keep their explicit grants, including an empty list. Exclusions are stored separately so an older helper cannot mistake them for grants. The desktop resolves sessions lazily for new projects and still reads the previous cache format. The helper rechecks every read and invalidates outstanding requests when the policy changes. Each build now contains 32 patched paths and 11 shared source files.

**macOS support in 0.11.0.** The Apple silicon stable desktop [v0.1.16](https://github.com/pingdotgg/t3code/commit/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff) has the custom frontend bridge, desktop origin and bundled recovery used here. Its release commit, signed application archive and CLI match. Use the reviewed 6145 integration patch and existing overlay. Stable needs one extra React atom import in Settings. The remaining changes use the three-way merge, additive translation merge and regenerated route tree. The stable test baseline has 262 tests in twelve web suites. The Linux nightly baseline requires at least 266.

[Mac setup](SETUP.md#macos-on-apple-silicon) describes the manual installation. [Desktop verification](updates/macos.py) checks the publisher, Gatekeeper, version, pinned app archive and CLI. [Sandbox profiles](updates/macos_sandbox.py) separate dependency downloads from local execution. Verification permits the loopback traffic needed for fixtures, denies existing listeners and the helper port, and blocks the normal Keychain and launchctl. Mac tests share the graphical session and use mock Chromium key storage. The packaged test redirects only the disposable renderer’s helper requests to an ephemeral synthetic graph. It checks loading, reloading, pairing, local defaults and opt-out, same-version fallback and bundled recovery before publication. The test-only outer sandbox remains in effect for Electron subprocesses.

[LaunchAgent management](updates/mac_cli.py) checks the checkout and job before making changes. The [native bridge](helper/keychain.swift) stores generic passwords under random slot IDs. Graph grants, enrollment, per-project sessions and model context retain the v2 protocol. No macOS update job is installed. Future stable commits and app archives need new pins and verification before use.

**December 17, 2026.** All four local implementation steps passed their source distribution checks.

- **R1.** Started a separate history. Original code uses the [MIT license](LICENSE). Retained the complete [upstream notice](LICENSE-T3). The [release check](scripts/check-release.py) reads a Git archive, checks its file types and notice, and flags likely private paths or credentials. Review commit identities and private identifiers separately. Never archive the working directory.
- **R2.** Before changing the helper, reconstructed the 42-path diffs and matched both original digests above. Retained both baselines to exercise compatibility with two web dependency versions. The published recipes have separate [pins](updates/source.py) after removal of legacy import UI. Each patch modifies 32 existing files. Nine standalone frontend modules and the shared protocol supply the other ten. Changes to their contents invalidate cached builds.
- **R3.** Review identified conflicts with the pilot, inherited desktop credentials in tests, and dependencies on preinstalled build tools. Isolated the service names, loopback port 39548, browser stores, keyring entries, XDG paths and protocol issuer. Removed old key import. Locked tools in [package-lock.json](package-lock.json) and used the target checkout’s Vite+ executable. The pinned browser revision covers the tested nightlies. Future browser or dependency changes may require updating these pins.
- **R4.** Prepared 6373 from an exported source tree with empty user caches and isolated XDG directories. It took about 150 seconds here. Used an Arch Xvfb executable on the test path. Scoped lint, types, translation checks, reverse application of the generated diff, production assets and packaged launch and reload passed on all three versions. Results below reflect the independent source distribution.

| T3 nightly | Helper tests | Provider replays | Web tests | Packaged desktop |
| --- | ---: | ---: | ---: | --- |
| [6145][early] | 10 | 6 | 265 | Launch and reload |
| [6360][base] | 10 | 6 | 307 | Launch and reload |
| [6373][target] | 10 | 6 | 308 | Launch, reload, same-version recovery and bundled fallback |

The installer tests use temporary directories, a replacement service manager command and real systemd unit validation. Eighteen updater tests and four installation tests passed. An installation rehearsal reused the verified build, preserved a custom 04:45 timer on reinstall and removed the units without deleting the managed frontend. The actual helper started on isolated loopback. Its version 2 handshake succeeded and the old pairing endpoint returned 404. The original installation’s unit files, service status, next scheduled check, desktop folder, managed version pointers and graph metadata were unchanged.

The release rehearsal used synthetic graph data and a disposable desktop profile. It did not activate a second login service, use real Roam credentials or send a live model request. A different distribution or desktop release needs separate validation.

### References

- [T3 source license][license], [branding rules][marks], [desktop integration][desktop] and [upstream contributor guidance][rules].
- [Playwright browser installation](https://playwright.dev/docs/browsers), [Vite+](https://viteplus.dev/guide/) and [systemd calendar timers](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html).

[license]: https://github.com/pingdotgg/t3code/blob/main/LICENSE
[marks]: https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md
[desktop]: https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md
[rules]: https://github.com/pingdotgg/t3code/blob/a00766079a851f2a9b28d388725d9541cdad1c82/AGENTS.md
[early]: https://github.com/pingdotgg/t3code/commit/4686cc9ca9418fbef01d95466be43f66f2df5b8d
[base]: https://github.com/pingdotgg/t3code/commit/e2f49af163ac82ee0a146140a24faa42372c9f8a
[target]: https://github.com/pingdotgg/t3code/commit/a00766079a851f2a9b28d388725d9541cdad1c82
