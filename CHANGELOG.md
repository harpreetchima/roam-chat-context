# Changelog

## [Unreleased]

### Changed

- On macOS and Linux, newly connected graphs include all current and future local projects by default. Exclude individual projects or turn the default off to select projects one at a time. Previously saved graphs keep their permissions until you enable the new option in **Project access**.

### Added

- Apple silicon macOS support for the official T3 Code (Beta) v0.1.16 stable desktop. The installer verifies the signed app and bundled CLI, builds the shared frontend, stores graph keys in Keychain and runs the helper as a per-user LaunchAgent.
- Manual macOS checks and same-version recovery, including disposable desktop pairing, reload and bundled fallback checks. Linux nightly discovery and opt-in scheduling remain available.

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

[Unreleased]: https://github.com/harpreetchima/roam-chat-context/compare/v0.10.0...main
[0.10.0]: https://github.com/harpreetchima/roam-chat-context/releases/tag/v0.10.0
