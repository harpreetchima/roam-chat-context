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
