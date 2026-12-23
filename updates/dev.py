"""Editable, disposable T3 web checkout. Never stage or activate a release."""

import argparse
import fcntl
import hashlib
import json
import os
import platform
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

import source
from nightly import installed_tag
from source import OVERLAY, ROOT, ROUTE, Review, digest, git, overlay_bytes


def recipe(tag):
    # Changes to mapped files sync in place. Changes to how we map them need a new tree.
    files = (
        ROOT / "package.json",
        ROOT / "package-lock.json",
        Path(__file__),
        Path(source.__file__),
        source.patch(source.baseline_for(tag)),
    )
    return hashlib.sha256("".join(map(digest, files)).encode()).hexdigest()


def environment(home):
    # Never forward a parent agent's ports, credentials, proxies or Vite overrides.
    # Resolve Node before switching HOME so a version-manager shim cannot reinstall it.
    node = subprocess.check_output(
        ["node", "-p", "process.execPath"], text=True
    ).strip()
    return {
        "PATH": str(Path(node).parent) + os.pathsep + os.environ["PATH"],
        "HOME": str(home),
        "LANG": "en_US.UTF-8",
        "T3CODE_DEV_SEED": "0",
        "T3CODE_DEV_INSTANCE": home.parent.name,
        "VP_NO_UPDATE_CHECK": "1",
        "CI": "1",
    }


def install(work, tools, env):
    for name in ("package.json", "package-lock.json"):
        shutil.copyfile(ROOT / name, tools / name)
    subprocess.run(
        [
            "npm",
            "ci",
            "--ignore-scripts",
            "--include=optional",
            "--omit=dev",
            "--no-fund",
            "--no-audit",
        ],
        cwd=tools,
        env=env,
        check=True,
    )
    target = "darwin-arm64" if sys.platform == "darwin" else "linux-x64"
    pnpm = tools / "node_modules/@pnpm" / ("exe." + target) / "pnpm"
    # dev:web lives in the scripts workspace, with its own dependencies.
    subprocess.run(
        [
            pnpm,
            "install",
            "--filter",
            "@t3tools/web...",
            "--filter",
            "@t3tools/scripts...",
            "--frozen-lockfile",
            "--ignore-scripts",
            "--package-import-method=copy",
        ],
        cwd=work,
        env=env,
        check=True,
    )


def sync(work, previous):
    changes = {}
    for name in OVERLAY:
        dest = work / name
        if (
            dest.resolve() != dest
            or not dest.is_file()
            or digest(dest) != previous[name]
        ):
            raise Review(
                "Edited or missing cached file. Save your changes first: " + str(dest)
            )
        data = overlay_bytes(work, name, previous["tag"])
        if hashlib.sha256(data).hexdigest() != previous[name]:
            changes[name] = data
    for name, data in changes.items():
        dest = work / name
        with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
            tmp.write(data)
        os.replace(tmp.name, dest)
        previous[name] = digest(dest)
    if changes:
        save(work, previous)


def save(work, state):
    with tempfile.NamedTemporaryFile(dir=work.parent, mode="w", delete=False) as tmp:
        json.dump(state, tmp)
    os.replace(tmp.name, work.parent / "source.json")


def prepare(folder, tag, env):
    work = folder / "source"
    if folder.is_symlink():
        raise Review("Redirected development cache: " + str(folder))
    if not folder.exists():
        print("Preparing T3 web", tag, flush=True)
        sha = source.resolve(tag)
        with tempfile.TemporaryDirectory(dir=folder.parent) as scratch:
            tmp = Path(scratch)
            checkout = tmp / "source"
            checkout.mkdir()
            source.checkout(checkout, tag, sha)
            source.apply(checkout, tag)
            # Direct patches are already in the index. Later releases merge the
            # language files in the working tree. Track both before checking edits.
            git(checkout, "add", "-u", "--", source.I18N)
            state = {name: digest(checkout / name) for name in OVERLAY}
            state.update(tag=tag, base=sha, tree=git(checkout, "write-tree").strip())
            install(checkout, tmp, env)
            save(checkout, state)
            tmp.rename(folder)
    marker = folder / "source.json"
    if (
        marker.resolve() != marker
        or not marker.is_file()
        or work.resolve() != work
        or (work / ROUTE).is_symlink()
        or (work / ".git").is_symlink()
        or not (work / ".git").is_dir()
    ):
        raise Review("Unrecognized development cache: " + str(folder))
    state = source.parse(marker.read_text())
    if (
        state["tag"] != tag
        or state["base"] != source.COMMITS.get(tag, state["base"])
        or git(work, "rev-parse", "HEAD").strip() != state["base"]
        or git(work, "write-tree").strip() != state["tree"]
        or set(git(work, "diff", "--name-only").splitlines()) - set(OVERLAY) - {ROUTE}
        or git(work, "ls-files", "--others", "--exclude-standard")
        or any(
            (d / name).exists()
            for d in (work, work / "apps/web")
            for name in (
                ".env",
                ".env.local",
                ".env.development",
                ".env.development.local",
            )
        )
    ):
        raise Review("Unexpected edits in cached checkout. Inspect " + str(work))
    sync(work, state)
    return work, state


def run(check):
    if (sys.platform, platform.machine()) not in (
        ("linux", "x86_64"),
        ("darwin", "arm64"),
    ):
        raise Review("Use Linux x86-64 or Apple silicon macOS")
    tag = installed_tag()
    key = recipe(tag)
    identity = f"{ROOT}:{sys.platform}:{platform.machine()}:{tag}:{key}"
    cache = Path(os.getenv("XDG_CACHE_HOME", Path.home() / ".cache")).resolve()
    base = (
        cache
        / "roam-chat-context-dev"
        / hashlib.sha256(identity.encode()).hexdigest()[:24]
    )
    base.mkdir(mode=0o700, parents=True, exist_ok=True)
    if (
        base.resolve() != base
        or base.stat().st_uid != os.getuid()
        or base.stat().st_mode & 0o077
    ):
        raise Review("Expected a private development cache: " + str(base))
    home = base / "home"
    if home.is_symlink() or (base / "lock").is_symlink():
        raise Review("Redirected development files in " + str(base))
    home.mkdir(exist_ok=True)
    env = environment(home)
    with (base / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        work, state = prepare(base / "web", tag, env)
        env["PATH"] = str(work / "node_modules/.bin") + os.pathsep + env["PATH"]
        vp = work / "node_modules/.bin/vp"
        if check:
            return subprocess.run(
                [vp, "test", "run", "apps/web/src/roam/references.test.ts"],
                cwd=work,
                env=env,
                check=False,
            ).returncode
        print(
            f"Compare About T3 Code with {tag}. Save drafts, then paste the Local URL below"
            " in View → Use Custom Frontend. Check the fingerprint before trusting. Return to your managed folder or Restore Bundled"
            " Frontend before stopping with Ctrl+C.",
            flush=True,
        )
        server = subprocess.Popen(
            [vp, "run", "dev:web"], cwd=work, env=env, start_new_session=True
        )
        try:
            while True:
                try:
                    return server.wait(timeout=0.4)
                except subprocess.TimeoutExpired:
                    if recipe(tag) != key:
                        raise Review("Build inputs changed. Restart ./dev.sh.")
                    sync(work, state)
        finally:
            if server.poll() is None:
                os.killpg(server.pid, signal.SIGTERM)
                try:
                    server.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    os.killpg(server.pid, signal.SIGKILL)
                    server.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", nargs="?", choices=["check"])
    args = parser.parse_args()
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        sys.exit(run(args.action == "check"))
    except KeyboardInterrupt:
        sys.exit(130)
    except BlockingIOError:
        sys.exit("This checkout is in use. Stop ./dev.sh before starting it again.")
    except (
        Review,
        source.Retry,
        OSError,
        KeyError,
        ValueError,
        subprocess.SubprocessError,
    ) as e:
        sys.exit(str(e))
