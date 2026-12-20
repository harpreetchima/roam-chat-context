"""Inspect a Git tree as it would be shared. Prints findings without secret values."""

import hashlib
import io
import re
import subprocess
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOP = {
    ".gitattributes",
    ".gitignore",
    "LICENSE",
    "LICENSE-T3",
    "README.md",
    "CHANGELOG.md",
    "SETUP.md",
    "DESIGN.md",
    "install.sh",
    "roam.sh",
    "nightly.sh",
    "package.json",
    "package-lock.json",
}
# Only ship the two picker packages and their synthetic test inputs. In
# particular, leave generated SDK declarations and local app settings out.
PICKERS = {
    "integrations/tern/README.md",
    "integrations/tern/plugin.toml",
    "integrations/tern/host.luau",
    "integrations/tern/window.luau",
    "integrations/tern/test/picker.test.mjs",
    "integrations/tern/test/fixtures/fake-roam-picker.mjs",
    "integrations/herdr/README.md",
    "integrations/herdr/keys.json",
    "integrations/herdr/mods/roam-picker/main.js",
    "integrations/herdr/mods/roam-picker/lib.js",
    "integrations/herdr/mods/roam-picker/mod.json",
    "integrations/herdr/test/picker.test.mjs",
    "integrations/herdr/test/fixtures/search.json",
    "integrations/herdr/test/fixtures/resolve.json",
} | {
    f"integrations/tern/test/fixtures/{action}-{kind}.json"
    for action in ("search", "resolve")
    for kind in ("block", "page")
}
REQUIRED = TOP | {
    "helper/access.ts",
    "helper/keychain.swift",
    "checks/keychain.ts",
    "checks/isolation.cjs",
    "checks/settings.cjs",
    "updates/mac.sh",
    "updates/mac_cli.py",
    "updates/macos.py",
    "updates/macos_sandbox.py",
    "updates/sandbox.sh",
    "updates/units.sh",
}
SOURCE = {
    "frontend": {".ts", ".tsx"},
    "helper": {".ts", ".swift"},
    "checks": {".cjs", ".ts", ".sh"},
    "tests": {".py"},
    "scripts": {".py"},
    "updates": {".py", ".sh", ".js", ".cjs", ".html"},
    "patches": {".patch"},
}
NOTICE = "935d8f2af0c703f9c39517ee57cc4930b19d02d533be930b63f0e82f93614b43"
FIXTURES = {"FAKEONLY", "fixture", "no", "test-sentinel"}
SENSITIVE = re.compile(
    r"/(?:home/(?!build\b)|Users/)[\w.-]+|(?:https://\d+\.basecamp\.com|t3-thread:/{2})"
    r"|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:github_pat_|gh[pousr]_|sk-(?:proj-)?)[\w-]{22,}"
)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def audit():
    if sys.argv[1:] not in ([], ["--staged"]):
        raise SystemExit("Usage: python3 scripts/check-release.py [--staged]")
    staged = "--staged" in sys.argv
    tree = git("write-tree").strip().decode() if staged else "HEAD"
    files = set()
    with tarfile.open(
        fileobj=io.BytesIO(git("archive", "--format=tar", tree))
    ) as archive:
        for entry in archive:
            if entry.isdir():
                continue
            path = Path(entry.name)
            if (
                not entry.isfile()
                or entry.size > 1024**2
                or (
                    entry.name not in TOP
                    and entry.name not in PICKERS
                    and (
                        path.suffix not in SOURCE.get(path.parts[0], set())
                        or any(
                            part.startswith(".")
                            or part.endswith((".app", ".framework", ".bundle", ".dSYM"))
                            or part in {"node_modules", "dist", "builds"}
                            for part in path.parts
                        )
                    )
                )
            ):
                raise SystemExit("Unexpected file in Git archive. Review git ls-files.")
            files.add(entry.name)
            blob = archive.extractfile(entry).read()
            if (
                entry.name == "LICENSE-T3"
                and hashlib.sha256(blob).hexdigest() != NOTICE
            ):
                raise SystemExit("Upstream copyright notice changed")
            content = entry.name + "\n" + blob.decode()
            if (
                "\0" in content
                or SENSITIVE.search(content)
                or any(
                    key not in FIXTURES
                    for key in re.findall(r"roam-graph-token-([\w-]+)", content)
                )
            ):
                raise SystemExit(f"Review potential private data in {entry.name}")
    if missing := REQUIRED - files:
        raise SystemExit(f"Missing required files: {sorted(missing)}")
    if not staged:
        metadata = git("log", "--all", "--format=%an <%ae>%n%cn <%ce>%n%B").decode()
        if SENSITIVE.search(metadata) or "roam-graph-token-" in metadata:
            raise SystemExit("Inspect Git metadata for sensitive content")
    print(
        f"PASS {len(files)} source files. Manually review author identities and history before sharing."
    )


if __name__ == "__main__":
    audit()
