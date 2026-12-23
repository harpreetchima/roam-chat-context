"""Isolated checkout, dependency download, offline tests and build receipts."""

import hashlib
import os
import re
import shutil
import stat
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from source import (
    OVERLAY,
    ROOT,
    ROUTE,
    STABLE,
    STABLE_17,
    Quarantine,
    Retry,
    Review,
    apply,
    baseline_for,
    checkout,
    digest,
    parse,
    patch,
    paths,
)

CACHE = (
    Path(os.getenv("XDG_CACHE_HOME", Path.home() / ".cache"))
    / "roam-chat-context-updater"
)
STATE = (
    Path(os.getenv("XDG_STATE_HOME", Path.home() / ".local/state"))
    / "roam-chat-context-updater"
)
LIVE = (
    Path(os.getenv("XDG_DATA_HOME", Path.home() / ".local/share"))
    / "roam-chat-context-frontend"
)
RECIPE = "roam-chat-context.1"


def regular(root, rel):
    path = root / rel
    if (
        not path.is_relative_to(root)
        or path.resolve() != path
        or not stat.S_ISREG(path.lstat().st_mode)
    ):
        raise Review("Unsafe or missing build file")
    return path


def select_electron(work):
    version = parse(regular(work, "apps/desktop/package.json").read_text())[
        "dependencies"
    ]["electron"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise Review("Unsupported Electron version")
    target = "darwin-arm64" if sys.platform == "darwin" else "linux-x64"
    filename = f"electron-v{version}-{target}.zip"
    checks = (work / "apps/desktop/node_modules/electron/checksums.json").resolve()
    if not checks.is_relative_to(work):
        raise Review("Runtime checksum outside checkout")
    expected = parse(regular(work, checks).read_text())[filename]
    dest = CACHE / "tools" / filename
    dest.parent.mkdir(parents=True, exist_ok=True)
    for path in [dest, *(CACHE.parent / "electron").glob("*/" + filename)]:
        if path.is_file() and digest(path) == expected:
            return path
    temp = dest.with_suffix(".part")
    with (
        urllib.request.urlopen(
            f"https://github.com/electron/electron/releases/download/v{version}/{filename}",
            timeout=120,
        ) as response,
        temp.open("wb") as out,
    ):
        shutil.copyfileobj(response, out)
    if digest(temp) != expected:
        raise Quarantine("Electron checksum mismatch")
    temp.replace(dest)
    return dest


def evidence(log, tag):
    text = re.sub(r"\x1b\[[0-9;]*[mK]", "", log.read_text(errors="replace"))
    markers = [
        "PASS isolated macOS network and files"
        if sys.platform == "darwin"
        else "PASS isolated network and display",
        "PASS profile t3code storage",
        "PASS profile t3code enroll",
        "PASS profile t3code-dev enroll",
        "PASS profile t3code restore",
        "PASS profile t3code-dev restore",
        "Found no warnings, lint errors, or type errors",
        "i18n catalogs match",
        "PASS complete verification",
        "Desktop credentials bypass environment proxies",
        "Native approval binds one profile",
        "manual codes expire",
        "connection labels follow committed slots",
        "RoamContext.integration.test.ts (6 tests)",
        "roam/references.test.ts (",
        "ChatView.browser.test.tsx (",
        "roam/RoamChat.browser.test.tsx (3 tests)",
        "Test Files  13 passed (13)",
        "ChatMarkdown.browser.test.tsx (",
        "SettingsSidebarNav.composition.browser.test.tsx (",
    ]
    if sys.platform == "darwin":
        inventory = {STABLE: (263, 19, 17, 71), STABLE_17: (311, 21, 25, 111)}
        if tag not in inventory:
            raise Review("Missing verification inventory for this release")
        total, queued, chat, markdown = inventory[tag]
        markers += [
            f"useQueuedRunEdit.browser.test.tsx ({queued} tests)",
            f"ChatView.browser.test.tsx ({chat} tests)",
            f"ChatMarkdown.browser.test.tsx ({markdown} tests)",
            "roam/references.test.ts (11 tests)",
        ]
    suites = re.findall(r"Tests\s+(\d+) passed \((\d+)\)", text)
    helpers = re.search(r"(?:ℹ|#) pass (\d+)", text)
    if (
        not helpers
        or int(helpers[1]) < 23
        or len(suites) != 2
        or any(a != b for a, b in suites)
        or int(suites[0][0]) < 6
        or (
            int(suites[1][0]) != total
            if sys.platform == "darwin"
            else int(suites[1][0]) < 266
        )
        or not all(m in text for m in markers)
    ):
        raise Review("Verification suite incomplete")
    return {
        "helper": int(helpers[1]),
        "replay": int(suites[0][0]),
        "web": int(suites[1][0]),
        "logSha256": digest(log),
    }


def fingerprint(tag):
    # Bind work to the reviewed source and tests, not to unrelated Git edits.
    sha = hashlib.sha256((RECIPE + sys.platform).encode())
    files = [
        patch(baseline_for(tag)),
        ROOT / "package.json",
        ROOT / "package-lock.json",
    ]
    for folder in ["updates", "checks", "helper"]:
        files.extend(
            sorted(
                p
                for p in (ROOT / folder).glob("*")
                if p.is_file()
                and p.suffix in {".py", ".ts", ".sh", ".cjs", ".js", ".html", ".swift"}
                and p.name
                not in {
                    "test_updates.py",
                    "dev.py",
                    "test_dev.py",
                    "service.sh",
                    "mac_cli.py",
                    "mac.sh",
                }
            )
        )
    for f in sorted(set(files).union(OVERLAY.values())):
        sha.update(
            f.relative_to(ROOT).as_posix().encode() + b"\0" + bytes.fromhex(digest(f))
        )
    return sha.hexdigest()


def step(phase, work, log):
    print(f"{phase} · {log}", flush=True)
    with log.open("ab") as out:
        result = subprocess.run(
            [sys.executable, "-EsB", ROOT / "updates/macos_sandbox.py", phase, work]
            if sys.platform == "darwin"
            else [ROOT / "updates/sandbox.sh", phase, work],
            check=False,
            stdout=out,
            stderr=out,
            stdin=subprocess.DEVNULL,
            timeout=1800,
            cwd=ROOT,
        )
    if result.returncode:
        if phase == "deps":
            raise Retry("Dependency installation failed")
        raise Review(f"Isolated {phase} failed")


def build(work, tag, sha, inputs, log, progress):
    if shutil.disk_usage(work).free < 10 * (1 << 30):
        raise Retry("Insufficient disk space for a disposable checkout")
    progress("fetching")
    checkout(work, tag, sha)
    progress("applying")
    allowed = apply(work, tag)
    source_tag = baseline_for(tag)
    # Reuse is decided from verified inputs before starting a job. Each fresh
    # attempt needs its own destination if a crash left an unselected copy.
    identity = hashlib.sha256((tag + sha + inputs + log.name).encode()).hexdigest()
    lock = digest(work / "pnpm-lock.yaml")
    protected = {name: digest(regular(work, name)) for name in allowed if name != ROUTE}
    progress("preparing")
    step("deps", work, log)
    runtime = select_electron(work)
    gitdir = work / ".git"
    if gitdir.resolve() != gitdir:
        raise Review("Invalid checkout")
    with (
        (gitdir / "fixture-electron.zip").open("xb") as dest,
        runtime.open("rb") as src,
    ):
        shutil.copyfileobj(src, dest)
    with (gitdir / "roam-build-id").open("x") as out:
        out.write(identity)
    progress("verifying")
    step("verify", work, log)
    result = evidence(log, tag)
    if any(digest(regular(work, name)) != value for name, value in protected.items()):
        raise Review("Unexpected source changes during verification")
    route = regular(work, ROUTE).read_text()
    if (
        route.count("from './routes/_chat.settings.roam'") != 1
        or "'/settings/roam'" not in route
    ):
        raise Review("Missing generated Roam Settings route")
    changed = set(regular(work, ".git/changed").read_text().splitlines())
    if (
        changed != allowed
        or regular(work, ".git/untracked").read_text().strip()
        or paths(regular(work, ".git/frontend.patch")) != allowed
    ):
        raise Review("Final patch includes unexpected or missing files")
    if fingerprint(tag) != inputs:
        raise Retry("Build recipe changed while running")
    return {
        "version": 1,
        "tag": tag,
        "base": sha,
        "id": identity,
        "recipe": RECIPE,
        "source": source_tag,
        "sourceDigest": inputs,
        "protocol": 2,
        "catalog": 2,
        "lockSha256": lock,
        "patchSha256": digest(work / ".git/frontend.patch"),
        "checks": result,
        "completed": int(time.time()),
    }
