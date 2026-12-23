# Changelog

## [Unreleased]

**Upgrading from 0.11.0?** Save your drafts and run [`./install.sh`](README.md#build-and-select-the-frontend) from the updated checkout to upgrade the helper and frontend together. Existing graph permissions carry over. [Native Mac verification](DESIGN.md#frontend-implementation-results) is still pending for this revision.

### Added

- Search encrypted hosted graphs through **Roam Desktop**. Use a read-only local token and keep the graph open and unlocked on this computer. Desktop requests bypass proxies, refuse redirects and never switch to Cloud. Based on [@salmonumbrella’s contribution](https://github.com/harpreetchima/roam-chat-context/pull/7) for [#6](https://github.com/harpreetchima/roam-chat-context/issues/6).
- Pair a new T3 profile from **Settings → Roam Research → Connect this device**. Compare the characters in T3 with the system prompt before approving. [Manual pairing](SETUP.md#recover-a-connection) remains available for recovery or replacement ([#5](https://github.com/harpreetchima/roam-chat-context/issues/5)).
- Open labeled `roam://` links and **Open in Roam** citations in Roam Desktop. If the app fails to open, use the browser link instead ([#16](https://github.com/harpreetchima/roam-chat-context/pull/16)).
- The [Apple silicon installer](SETUP.md#manual-checks-and-recovery-on-the-mac) recognizes signed **T3 Code (Beta) v0.1.17** and retains support for **v0.1.16**. Mac update checks remain manual ([#4](https://github.com/harpreetchima/roam-chat-context/issues/4)).
- Develop the frontend with [`./dev.sh`](README.md#edit-the-frontend) to see edits in T3 without reinstalling. Stop the server and run `./dev.sh check` for focused reference tests. Both commands reuse a matching T3 web checkout and skip release verification.

### Changed

- [Add graph](README.md#connect-a-graph) previews **Cloud** or **Desktop** when you paste a token. Pasting sends no request. T3 saves the label after a successful check ([#11](https://github.com/harpreetchima/roam-chat-context/pull/11)).
- **Linux update checks now prepare only the installed T3 nightly.** To have the frontend ready before upgrading, [prepare the next version](SETUP.md#control-updates) with `./nightly.sh prepare <exact-tag>`. Otherwise, T3 may open its bundled interface until a matching build is ready.
- Release preparation builds the web app once and checks that the files stay unchanged through testing and staging. Repeated installs can reuse a matching verified build.

### Fixed

- The Roam source chooser no longer conflicts with T3’s secrets dialog during setup. This conflict blocked Linux builds starting with Nightly 6533. [Packaged desktop checks](DESIGN.md#frontend-implementation-results) passed on Nightlies 6504, 6640 and 6670.
- Retrying an interrupted build uses a fresh directory so files left by the earlier attempt cannot block the retry.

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
