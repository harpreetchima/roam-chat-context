"""Desktop nightly discovery and installation of verified *frontend* artifacts only."""

import argparse
import fcntl
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

import build
import macos
import publish
from build import CACHE, LIVE, STATE
from source import (
    COMMITS,
    MAC_TAGS,
    NIGHTLY,
    ROOT,
    SHA,
    TAG,
    Quarantine,
    Retry,
    Review,
    digest,
    parse,
    resolve,
)

API = "https://api.github.com/repos/pingdotgg/t3code/releases"
URL = "https://github.com/pingdotgg/t3code/releases/download/"
APP = "T3-Code-Nightly-x86_64.AppImage"
STAGING = STATE / "prepared"
LEDGER = STATE / "releases.json"
SAFE = {
    "User-Agent": "roam-chat-context",
    "Accept": "application/vnd.github+json",
}


def request(endpoint, etag=None):
    headers = {**SAFE}
    if etag:
        headers["If-None-Match"] = etag
    try:
        with urllib.request.urlopen(
            urllib.request.Request(API + endpoint, headers=headers), timeout=25
        ) as res:
            return json.load(res), res.headers.get("ETag")
    except urllib.error.HTTPError as e:
        e.close()
        if e.code == 304:
            return None, etag
        retry = e.headers.get("Retry-After", "")
        reset = e.headers.get("X-RateLimit-Reset", "")
        err = Retry(f"Release feed HTTP {e.code}")
        err.after = max(
            int(time.time()) + (int(retry) if retry.isdecimal() else 60),
            int(reset)
            if reset.isdecimal() and e.headers.get("X-RateLimit-Remaining") == "0"
            else 0,
        )
        raise err from None
    except (OSError, ValueError):
        raise Retry("Release feed unavailable") from None


def release(item, *, stable=False):
    tag = item.get("tag_name", "")
    if not (
        isinstance(tag, str)
        and (tag in MAC_TAGS if stable else NIGHTLY.fullmatch(tag))
        and item.get("prerelease") is (not stable)
        and item.get("draft") is False
        and item.get("published_at")
        and type(item.get("id")) is int
    ):
        return None
    if item.get("url") != API + "/" + str(item["id"]):
        raise Review("Unexpected release repository")
    commit = item.get("target_commitish", "")
    if stable and commit != COMMITS[tag]:
        raise Quarantine("Stable release source changed")
    return {
        "tag": tag,
        "releaseId": item["id"],
        "upstream": commit if SHA.fullmatch(commit) else None,
        "published": item["published_at"],
    }


def by_tag(tag):
    if not TAG.fullmatch(tag):
        raise Review("An exact release tag is required")
    item, _ = request("/tags/" + tag)
    meta = release(item, stable=tag in MAC_TAGS)
    if not meta or meta["tag"] != tag:
        raise Review("Not a published T3 release")
    return meta, item


def discover(db, installed, fetch=request):
    """Use a high water mark only after all pages have been read successfully."""
    checkpoint = db.get("checkpoint")
    seen = {}
    etag = db.get("etag")
    first = None
    page = 1
    while True:
        items, new_etag = fetch(
            f"?per_page=20&page={page}", etag if page == 1 else None
        )
        if items is None:
            break
        if page == 1:
            etag = new_etag
        if not isinstance(items, list):
            raise Retry("Malformed release feed")
        reached = False
        for item in items:
            meta = release(item)
            if not meta:
                continue
            first = first or meta
            if meta["releaseId"] == checkpoint:
                reached = True
            tag = meta["tag"]
            if tag in seen and seen[tag]["releaseId"] != meta["releaseId"]:
                raise Quarantine("Conflicting identities for " + tag)
            if (
                tag == installed
                or tag in db["jobs"]
                or (not reached and (checkpoint or meta == first))
            ):
                seen[tag] = meta
        if reached or not checkpoint or len(items) < 20:
            break
        page += 1
        if page > 50:
            raise Review("Release checkpoint not found. Inspect the feed.")
    if installed and installed not in seen and installed not in db["jobs"]:
        seen[installed] = by_tag(installed)[0]
    # Update the cursor even if a port needs human attention. Jobs survive independently.
    for tag, meta in seen.items():
        old = db["jobs"].get(tag)
        if old and (
            old["releaseId"] != meta["releaseId"]
            or (
                old.get("base") and meta["upstream"] and old["base"] != meta["upstream"]
            )
        ):
            old.update(status="quarantined", reason="Release changed after discovery")
        elif not old:
            db["jobs"][tag] = {**meta, "status": "discovered", "attempts": 0}
    if first:
        db.update(checkpoint=first["releaseId"], etag=etag)
    db["lastCheck"] = int(time.time())


def installed_tag():
    if sys.platform == "darwin":
        return macos.installed_tag()
    info = subprocess.run(
        ["t3", "--version"], check=False, capture_output=True, text=True, timeout=35
    )
    tag = info.stdout.strip().removeprefix("t3 ")
    if info.returncode or not tag:
        raise Retry("Cannot determine installed T3 version")
    if not NIGHTLY.fullmatch(tag):
        raise Review("Expected the official T3 Code nightly CLI. Check t3 --version.")
    return tag


def load():
    data = parse(LEDGER.read_text()) if LEDGER.exists() else {"version": 1, "jobs": {}}
    if data["version"] != 1 or not all(
        TAG.fullmatch(t)
        and t == j["tag"]
        and (t in MAC_TAGS) == (sys.platform == "darwin")
        for t, j in data["jobs"].items()
    ):
        raise Review("Invalid updater ledger")
    return data


def save(db):
    publish.atomic(LEDGER, db)


def notify(job, reason):
    if job.get("alert") == reason:
        return
    print(job.get("tag", "Nightly feed"), reason, file=sys.stderr)
    try:
        sent = subprocess.run(
            [
                "notify-send",
                "--app-name=Roam Chat Context",
                "Roam Chat Context · " + job.get("tag", "nightly checks"),
                reason,
            ],
            check=False,
            timeout=10,
            capture_output=True,
        )
        if sent.returncode == 0:
            job["alert"] = reason
    except (OSError, subprocess.SubprocessError):
        pass


def desktop_shell(work, tag, sha):
    """Check the installed Mac app or fetch the digest-pinned Linux binary."""
    if sys.platform == "darwin":
        return macos.desktop(tag, sha)
    meta, item = by_tag(tag)
    if meta["upstream"] and meta["upstream"] != sha:
        raise Quarantine("AppImage release source changed")
    url = URL + tag + "/" + APP
    matches = [
        x
        for x in item["assets"]
        if x["name"] == APP and x["browser_download_url"] == url
    ]
    if not matches:
        raise Retry("Waiting for the Linux desktop release")
    expected = (matches[0].get("digest") or "").removeprefix("sha256:")
    if len(matches) != 1 or not publish.HEX.fullmatch(expected):
        raise Review("Cannot authenticate the Linux release asset")
    image = work / "T3.AppImage"
    with (
        urllib.request.urlopen(
            urllib.request.Request(url, headers={"User-Agent": SAFE["User-Agent"]}),
            timeout=150,
        ) as res,
        image.open("xb") as f,
    ):
        shutil.copyfileobj(res, f)
    if digest(image) != expected:
        raise Quarantine("AppImage failed digest verification")
    image.chmod(0o700)
    # The native extractor sees only an empty disposable directory and its own image.
    subprocess.run(
        [
            "bwrap",
            "--unshare-all",
            "--die-with-parent",
            "--new-session",
            "--clearenv",
            "--ro-bind",
            "/usr",
            "/usr",
            "--symlink",
            "usr/lib",
            "/lib64",
            "--symlink",
            "usr/lib",
            "/lib",
            "--dev",
            "/dev",
            "--proc",
            "/proc",
            "--bind",
            work,
            "/image",
            "--chdir",
            "/image",
            "./T3.AppImage",
            "--appimage-extract",
        ],
        check=True,
        timeout=120,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return work / "squashfs-root"


def packaged(work, app, folder, tag, log, scenario="normal"):
    for path in [app, folder, work]:
        if path.resolve() != path or not path.is_dir():
            raise Review("Unsafe smoke test path")
    with log.open("ab") as out:
        check = subprocess.run(
            [
                sys.executable,
                "-EsB",
                ROOT / "updates/macos_sandbox.py",
                "packaged",
                work,
                app,
                folder,
                tag,
                scenario,
            ]
            if sys.platform == "darwin"
            else [ROOT / "checks/packaged.sh", work, app, folder, tag, scenario],
            check=False,
            cwd=ROOT,
            stdin=subprocess.DEVNULL,
            stdout=out,
            stderr=out,
            timeout=110,
        )
    if check.returncode or f"PASS packaged {tag} {scenario}" not in log.read_text(
        errors="replace"
    ):
        raise Review("Packaged T3 launch or reload failed")


def finish(work, info, log, app, automatic, installed):
    tag = info["tag"]
    if (
        build.fingerprint(tag) != info["sourceDigest"]
        or build.evidence(log, tag) != info["checks"]
        or digest(build.regular(work, ".git/frontend.patch")) != info["patchSha256"]
    ):
        raise Quarantine("Verification receipt changed before publication")
    with tempfile.TemporaryDirectory(prefix="smoke-", dir=CACHE) as scratch:
        smoke = Path(scratch)
        record = publish.stage(smoke, work, info)
        publish.activate(smoke, tag, record)
        packaged(work, app, smoke, tag, log.with_suffix(".desktop.log"))
        if sys.platform == "darwin":
            # Exercise both recovery paths without touching the live pointer.
            ptr = publish.pointer(smoke, tag)
            selection = smoke / "versions" / (tag + ".json")
            broken = {"id": "0" * 64, "manifest": "0" * 64}
            publish.atomic(selection, {**ptr, "current": broken, "previous": record})
            packaged(work, app, smoke, tag, log.with_suffix(".desktop.log"), "rollback")
            selection.unlink()
            packaged(work, app, smoke, tag, log.with_suffix(".desktop.log"), "fallback")
            publish.activate(smoke, tag, record)
            macos.desktop(tag, info["base"])
        archive = STATE / "patches" / (tag + "-" + info["id"] + ".patch")
        archive.parent.mkdir(exist_ok=True, parents=True)
        if not archive.exists():
            shutil.copyfile(work / ".git/frontend.patch", archive)
        if digest(archive) != info["patchSha256"]:
            raise Quarantine("Patch archive changed")
        if resolve(tag) != info["base"]:
            raise Quarantine("Tag moved during verification")
        if automatic and installed_tag() != installed:
            print("T3 changed during verification. Staging only.", file=sys.stderr)
            automatic = False
        if build.fingerprint(tag) != info["sourceDigest"]:
            raise Retry("Build inputs changed during the desktop test")
        publish.promote(smoke, LIVE if automatic else STAGING, tag, record)
    return {
        "status": "ready",
        "record": record,
        "base": info["base"],
        "inputs": info["sourceDigest"],
        "checks": info["checks"],
        "activeFolder": automatic,
        "readyAt": int(time.time()),
        "log": str(log),
        "attempts": 0,
        "reason": "",
        "nextTry": 0,
    }


def run_job(db, job, automatic, installed):
    tag = job["tag"]
    job.update(attempts=job.get("attempts", 0) + 1, reason="", log="")

    def progress(stage):
        print(tag, stage, flush=True)
        job["status"] = stage
        save(db)

    progress("resolving")
    missing = automatic and tag == installed and not publish.pointer(LIVE, tag)
    inputs = build.fingerprint(tag)
    job["inputs"] = inputs
    sha = resolve(tag)
    if any(v and v != sha for v in [job.get("base"), job.get("upstream")]):
        raise Quarantine("Release tag identity changed")
    job["base"] = sha
    log = STATE / "logs" / f"{tag}-{time.time_ns()}.log"
    log.parent.mkdir(exist_ok=True, parents=True)
    job["log"] = str(log)
    # Vite walks ancestors for manifests. Never give a macOS build access
    # to a package.json in the developer's real home directory.
    parent = "/private/tmp" if sys.platform == "darwin" else CACHE
    with tempfile.TemporaryDirectory(prefix="rcc-job-", dir=parent) as temp:
        checkout = Path(temp) / "source"
        checkout.mkdir()
        info = build.build(checkout, tag, sha, inputs, log, progress)
        progress("desktop-test")
        image = Path(temp) / "image"
        image.mkdir()
        shell = desktop_shell(image, tag, sha)
        result = finish(checkout, info, log, shell, automatic, installed)
        job.update(result)
    if (job.pop("alert", None) or missing) and job.get("activeFolder"):
        notify(
            job,
            "Verified. If bundled T3 is active, select " + str(LIVE),
        )
        job.pop("alert", None)
    save(db)


def pending(db, installed, now):
    # Keep the entire history for identity and retry checks. A skipped release
    # becomes eligible only when installed or explicitly requested.
    job = db["jobs"].get(installed)
    if not job or job["status"] in ("needs-review", "quarantined"):
        return []
    if job["status"] == "ready":
        folder = LIVE if job.get("activeFolder") else STAGING
        if job.get("inputs") == build.fingerprint(installed):
            selected = publish.pointer(folder, installed)
            if selected:
                if selected["current"] != job["record"]:
                    raise Quarantine("Selection disagrees with verified build")
                manifest = folder / "builds" / job["record"]["id"] / "connector.json"
                if manifest.is_file():
                    return []
    elif now < job.get("nextTry", 0):
        return []
    return [job]


def reuse(db, job, activate, installed):
    tag = job["tag"]
    folder = LIVE if job["activeFolder"] else STAGING
    selection = publish.pointer(folder, tag)
    if not selection or selection["current"] != job["record"]:
        raise Quarantine("Selection disagrees with verified build")
    info = publish.verify(folder, tag, job["record"])
    if (
        info["sourceDigest"] != job["inputs"]
        or info["checks"] != job["checks"]
        or info["base"] != job["base"]
        or info["recipe"] != build.RECIPE
        or resolve(tag) != info["base"]
        or build.evidence(Path(job["log"]), tag) != info["checks"]
        or build.fingerprint(tag) != info["sourceDigest"]
    ):
        raise Quarantine("Verification receipt changed. Review and prepare again.")
    if activate and installed_tag() != installed:
        raise Retry(
            "T3 changed during verification. Check the installed release again."
        )
    if activate and folder != LIVE:
        # Preserve a same-tag backup on first enrollment, never unrelated tags.
        if not publish.pointer(LIVE, tag) and selection.get("previous"):
            publish.promote(folder, LIVE, tag, selection["previous"])
        publish.promote(folder, LIVE, tag, job["record"])
        job["activeFolder"] = True
        save(db)


def check(db, args):
    installed = installed_tag()
    automatic = (STATE / "automatic").is_file()
    now = int(time.time())
    if sys.platform == "darwin" and args.action == "check":
        # Never poll or prepare unrelated nightlies on this Mac.
        job = db["jobs"].get(installed)
        if args.dry_run:
            by_tag(installed)
            if resolve(installed) != COMMITS[installed]:
                raise Quarantine("Stable tag changed")
            eligible = not job or bool(pending(db, installed, now))
            print(
                json.dumps(
                    {
                        "installed": installed,
                        "wouldPrepare": [installed] if eligible else [],
                    }
                )
            )
            return 0
        if job and job["status"] in ("needs-review", "quarantined"):
            raise Review("Inspect the installed release before explicitly retrying")
        if job and job["status"] == "retryable" and now < job["nextTry"]:
            print("Release retry deferred")
            return 0
        args.tag = installed
    if sys.platform == "darwin" and args.tag != installed:
        raise Review("Prepare only the installed Mac version")
    if args.action == "check" and sys.platform != "darwin":
        if db.get("nextPoll", 0) > now:
            print("Release API retry deferred")
            return 0
        discover(db, installed)
        queue = pending(db, installed, now)
        if args.dry_run:
            print(
                json.dumps(
                    {"installed": installed, "wouldPrepare": [q["tag"] for q in queue]}
                )
            )
            return 0
        db.pop("nextPoll", None)
        db.pop("feedError", None)
        db.pop("alert", None)
        save(db)
        for job in db["jobs"].values():
            if job["status"] == "quarantined":
                notify(job, job["reason"])
        save(db)
        if not queue:
            job = db["jobs"].get(installed, {})
            if automatic and job.get("status") == "ready" and not job["activeFolder"]:
                reuse(db, job, True, installed)
            print("No new eligible builds")
    else:
        tag = args.tag
        meta, _ = by_tag(tag)
        job = db["jobs"].setdefault(
            tag, {**meta, "status": "discovered", "attempts": 0}
        )
        if (
            job.get("releaseId") != meta["releaseId"]
            or job["status"] == "quarantined"
            or (
                job.get("base")
                and meta.get("upstream")
                and job["base"] != meta["upstream"]
            )
        ):
            raise Quarantine("Inspect conflicting release identity")
        if (
            args.action != "retry"
            and job["status"] == "ready"
            and not pending(db, tag, now)
        ):
            reuse(db, job, automatic, installed)
            print("Already verified", tag)
            return 0
        queue = [job]
    failed = False
    for job in queue:
        try:
            run_job(db, job, automatic, installed)
        except (Exception, KeyboardInterrupt) as err:
            if isinstance(err, Quarantine):
                status = "quarantined"
            elif (
                isinstance(
                    err, (Retry, OSError, subprocess.TimeoutExpired, KeyboardInterrupt)
                )
                and job["attempts"] < 5
            ):
                status = "retryable"
            else:
                status = "needs-review"
            detail = (
                str(err) if isinstance(err, (Review, Retry)) else type(err).__name__
            )
            reason = f"{job['status']}: {detail}"
            if not job.get("log") or not Path(job["log"]).is_file():
                job["log"] = ""
            job.update(
                status=status,
                reason=reason,
                nextTry=max(
                    getattr(err, "after", 0),
                    int(time.time()) + min(21600, 600 * 2 ** min(job["attempts"], 6)),
                ),
            )
            if status != "retryable" or job["attempts"] >= 2:
                notify(job, reason + ". Run nightly.sh status.")
            print(job["tag"], status, reason, file=sys.stderr)
            save(db)
            failed = True
            if isinstance(err, KeyboardInterrupt):
                raise
            if getattr(err, "after", 0):
                db["nextPoll"] = err.after
                save(db)
                break
    return int(failed)


def main():
    parser = argparse.ArgumentParser()
    subs = parser.add_subparsers(dest="action", required=True)
    subs.add_parser("check").add_argument("--dry-run", action="store_true")
    for action in ("prepare", "stage", "retry", "verify", "verify-live", "rollback"):
        subs.add_parser(action).add_argument("tag")
    for action in ("status", "auto", "manual"):
        subs.add_parser(action)
    args = parser.parse_args()
    os.umask(0o077)
    if hasattr(args, "tag") and not TAG.fullmatch(args.tag):
        parser.error("Use the full release tag")
    if hasattr(args, "tag") and (sys.platform == "darwin") != (args.tag in MAC_TAGS):
        parser.error("Unsupported release for this platform")
    STATE.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    with (STATE / "lock").open("a") as lock:
        if args.action not in ("status", "verify", "verify-live"):
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                print("Another nightly operation is in progress", file=sys.stderr)
                return 75
        return dispatch(args)


def dispatch(args):
    db = load()
    automatic = (STATE / "automatic").is_file()
    if args.action == "status":
        print(
            "Automatic activation" if automatic else "Preparation only",
            LIVE if automatic else STAGING,
        )
        if db.get("lastCheck"):
            print(
                "Last feed check",
                time.strftime("%F %T %Z", time.localtime(db["lastCheck"])),
            )
        if db.get("feedError"):
            print(db["feedError"])
        for tag, job in sorted(db["jobs"].items()):
            print(tag, job["status"], job.get("reason", ""), job.get("log", ""))
        return 0
    if args.action == "manual":
        (STATE / "automatic").unlink(missing_ok=True)
        return 0
    if args.action == "stage" and automatic:
        raise Review(
            "Use a separate account for staging or switch to nightly.sh manual first"
        )
    if args.action == "auto":
        installed = installed_tag()
        job = db["jobs"].get(installed)
        if (
            not job
            or job["status"] != "ready"
            or job.get("inputs") != build.fingerprint(installed)
        ):
            raise Review("Prepare the installed release first")
        reuse(db, job, True, installed)
        publish.atomic(STATE / "automatic", {"enabled": True})
        print(LIVE)
        return 0
    if args.action in ("verify", "verify-live", "rollback"):
        if sys.platform == "darwin" and args.action in ("verify-live", "rollback"):
            macos.desktop(args.tag)
        job = db["jobs"].get(args.tag)
        if not job or "record" not in job:
            raise Review("No build available")
        folder = (
            LIVE if args.action == "verify-live" or job["activeFolder"] else STAGING
        )
        ptr = publish.pointer(folder, args.tag)
        if not ptr:
            raise Review("No selection for this version")
        if folder == LIVE:
            for name in ("index.html", "loader.js"):
                if build.regular(folder, name).read_bytes() != publish.loader(name):
                    raise Quarantine("Managed loader changed")
        if (job["activeFolder"] or folder == STAGING) and ptr["current"] != job[
            "record"
        ]:
            raise Quarantine("Unexpected active selection")
        if args.action == "rollback":
            prev = ptr.get("previous")
            if not prev:
                raise Review("No earlier build exists for this exact tag")
            publish.verify(folder, args.tag, prev)
            publish.atomic(
                folder / "versions" / (args.tag + ".json"),
                {**ptr, "current": prev, "previous": None},
            )
            job.update(
                record=prev,
                status="needs-review",
                reason="Rolled back. Rebuild explicitly after review.",
            )
            save(db)
        else:
            info = publish.verify(folder, args.tag, ptr["current"])
            print(args.tag, info["id"], info["checks"])
        return 0
    try:
        return check(db, args)
    except (Review, Retry, OSError, subprocess.TimeoutExpired) as e:
        if args.action == "check" and not args.dry_run:
            db["nextPoll"] = max(getattr(e, "after", 0), int(time.time()) + 600)
            db["feedError"] = (
                str(e)
                if isinstance(e, (Review, Retry))
                else "Release lookup unavailable"
            )
            notify(db, db["feedError"])
            save(db)
        raise


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (
        Review,
        Retry,
        OSError,
        ValueError,
        KeyError,
        subprocess.SubprocessError,
    ) as error:
        print(
            str(error) if isinstance(error, (Review, Retry)) else type(error).__name__,
            file=sys.stderr,
        )
        sys.exit(1)
