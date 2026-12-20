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
