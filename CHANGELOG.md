# Changelog

## [Unreleased]

- Edit the connector with [`./dev.sh`](README.md#edit-the-frontend) and run focused reference tests with `./dev.sh check`. Both reuse a matching T3 web checkout.
- Keep Roam’s browser scenarios here and mount the source chooser separately from T3’s secrets dialog. This resolves the composer conflict starting with Nightly 6533.
- Build release assets once at their final URL and check their hashes after verification. A changed verifier or connector requires fresh evidence.
- Limit Linux update checks to the installed version. [Prepare a specific nightly](SETUP.md#control-updates) to have it ready before upgrading. Mac checks remain manual.
- Open labeled `roam://#/app/<graph>/page/<uid>` links and **Open in Roam** citations in Roam Desktop. A failed launch offers a browser link.
- Support [T3 Code Nightly 6504](https://github.com/pingdotgg/t3code/releases/tag/v0.1.18-nightly.20261220.6504) on Linux. The updater uses this patch as its starting point for later nightlies and verifies each build separately.
- Approve a new T3 profile from **Settings → Roam Research → Connect this device**. Manual pairing remains available for recovery and replacement, with separate guidance for malformed and expired codes ([#5](https://github.com/harpreetchima/roam-chat-context/issues/5)).
- Use one graph form for **Cloud** and **Desktop**. T3 previews the destination and saves a label after verification. Desktop requests bypass environment proxies, refuse redirects and never fall back to Cloud. Based on [@salmonumbrella’s contribution](https://github.com/harpreetchima/roam-chat-context/pull/7) for [#6](https://github.com/harpreetchima/roam-chat-context/issues/6).
- Add a version-matched Apple silicon build for **T3 Code (Beta) v0.1.17** alongside **v0.1.16**, with a guarded upgrade from the original 0.11.0 Mac loader ([#4](https://github.com/harpreetchima/roam-chat-context/issues/4)).

## [0.11.0] - 2026-12-19

### Added

- Use Roam Chat Context on Apple silicon Macs with the signed **T3 Code (Beta) v0.1.16** stable app. The helper starts at login and stores graph keys in the macOS Keychain. [Mac setup and recovery](SETUP.md#macos-on-apple-silicon) covers manual update checks. Other Mac builds are unsupported.

### Changed

- **New graphs are available to all current and future local projects by default** on macOS and Linux. To start with no projects enabled, clear **All local projects by default** before saving a graph.
- In [Project access](README.md#change-project-access), exclude individual projects or switch to an explicit list. Turning the default off clears local access until you select projects. Turning it back on resets exclusions.

**Upgrading from 0.10.0?** Save your drafts and run `./install.sh` from the updated checkout to upgrade the helper and frontend together. Existing graphs keep their permissions. Enable the default separately for each graph you want to share across local projects.

## [0.10.0] - 2026-12-19

The first standalone release of Roam Chat Context brings notes from hosted Roam Research graphs into local T3 Code Nightly chats on Arch-family Linux (x86-64). Check the [tested nightlies](DESIGN.md#progress-and-decisions) and follow the [installation guide](README.md#install) to build a matching frontend.

### Added

- Search pages with `[[` and blocks with `((` in the chat composer. Suggestions appear after two search characters and show which graph each result comes from.
- Paste a reference such as `((abc123XYZ))` or `[[Venue notes]]`. When several graphs match, choose the source before sending. If a source cannot be resolved, the draft stays in the composer.
- Give Codex or Claude Code the text of a cited block when a message runs. Page citations include the title and source identifiers without importing the page contents.
- Read referenced blocks inline in replies, copy the text or reference, and open the source in Roam. **Current in Roam** marks a fresh lookup, separate from the text saved with the message.
- Build and test a matching frontend on demand or [schedule daily checks](SETUP.md#control-updates). You control when T3 itself updates. If a build fails at startup, the loader tries a verified backup for the same version before [returning to bundled T3](SETUP.md#when-a-nightly-changes).

### Security

- Pair one desktop profile with the local helper and store each graph’s API key in the desktop keyring. New graphs start with no project access. [Grant access](README.md#connect-a-graph) separately for each project.
- Revoke a project’s access to stop future reads from a graph. Previously cited text can remain in queued messages and chat history. See [data and removal](SETUP.md#data-and-removal) for credential cleanup.

[Unreleased]: https://github.com/harpreetchima/roam-chat-context/compare/v0.11.0...main
[0.11.0]: https://github.com/harpreetchima/roam-chat-context/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/harpreetchima/roam-chat-context/releases/tag/v0.10.0
