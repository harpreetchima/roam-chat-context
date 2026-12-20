"""Only this trusted, outside-the-sandbox step may change an active mapping."""

import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

from build import regular
from source import ROOT, SHA, STABLES, TAG, Quarantine, Review, digest, parse

HEX = re.compile("[a-f0-9]{64}")


def atomic(path, value):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(value, f, sort_keys=True, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        fd = os.open(path.parent, os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    finally:
        Path(tmp).unlink(missing_ok=True)


def loader(name):
    # Keep the trusted Linux entry byte-identical. On macOS allow only the
    # reviewed stable tags, before even requesting a pointer.
    contents = (ROOT / "updates" / name).read_bytes()
    if name == "loader.js" and sys.platform == "darwin":
        check = b"!nightly.test(tag)"
        if contents.count(check) != 1:
            raise Review("Review desktop version guard")
        contents = contents.replace(
            check, ("!" + json.dumps(STABLES) + ".includes(tag)").encode()
        )
    return contents


def initialize(folder):
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if folder.resolve() != folder or folder.stat().st_mode & 0o022:
        raise Review("Managed path must be real and private")
    for sub in ["builds", "versions"]:
        d = folder / sub
        d.mkdir(mode=0o700, exist_ok=True)
        if d.resolve() != d:
            raise Review("Redirected publication path")
    for name in ["loader.js", "index.html"]:
        target = folder / name
        source = loader(name)
        if target.exists():
            if regular(folder, name).read_bytes() != source:
                raise Review(
                    "Managed loader changed. Review before replacing the trusted entry."
                )
        else:
            temp = folder / (name + ".new")
            with temp.open("xb") as f:
                f.write(source)
            temp.replace(target)


def inventory(root):
    if root.resolve() != root or not root.is_dir():
        raise Review("Unsafe artifact root")
    assets = {}
    for path in root.rglob("*"):
        if path.is_symlink():
            raise Review("Artifact contains a link")
        if path.is_dir():
            continue
        rel = str(path.relative_to(root))
        if path.stat().st_nlink != 1 or not path.is_file():
            raise Review("Artifact contains a non-regular or shared file")
        if rel != "connector.json":
            assets[rel] = digest(path)
    return assets


def verify(folder, tag, record):
    if not TAG.fullmatch(tag) or not HEX.fullmatch(record["id"]):
        raise Review("Invalid artifact identity")
    directory = folder / "builds" / record["id"]
    path = regular(directory, "connector.json")
    if digest(path) != record["manifest"]:
        raise Quarantine("Manifest checksum failed")
    info = parse(path.read_text())
    if (
        info["version"] != 1
        or info["tag"] != tag
        or info["id"] != record["id"]
        or info["protocol"] != 2
        or info["catalog"] != 2
        or not SHA.fullmatch(info["base"])
        or not info["checks"]["web"]
        or "entry.txt" not in info["assets"]
        or inventory(directory) != info["assets"]
    ):
        raise Quarantine("Artifact contents disagree with the receipt")
    return info


def stage(folder, work, info):
    ident, tag = info["id"], info["tag"]
    if not HEX.fullmatch(ident) or not TAG.fullmatch(tag):
        raise Review("Unsafe artifact identity")
    initialize(folder)
    destination = folder / "builds" / ident
    dist = work / "apps/web/dist"
    files = inventory(dist)
    if (
        not files.get("index.html")
        or "entry.txt" in files
        or (dist / "connector.json").exists()
    ):
        raise Review("Unexpected web build layout")
    entry = (dist / "index.html").read_text()
    prefix = "/builds/" + ident + "/"
    if (
        entry.count('<script type="module"') != 1
        or 'src="' + prefix + "assets/" not in entry
    ):
        raise Review("Build does not use the exact approved asset base")
    for name in re.findall(r'(?:href|src)="([^"]+)"', entry):
        if not name.startswith(prefix) or name[len(prefix) :] not in files:
            raise Review("Unexpected launch asset")
    assets = {
        ("entry.txt" if name == "index.html" else name): value
        for name, value in files.items()
    }
    if destination.exists():
        record = {
            "id": ident,
            "manifest": digest(regular(destination, "connector.json")),
        }
        previous = verify(folder, tag, record)
        if any(
            previous[k] != info[k]
            for k in ["base", "sourceDigest", "patchSha256", "lockSha256"]
        ):
            raise Quarantine("Conflicting build identity")
        return record
    with tempfile.TemporaryDirectory(dir=folder / "builds", prefix=".stage-") as tmp:
        out = Path(tmp)
        for name in assets:
            source = dist / ("index.html" if name == "entry.txt" else name)
            (out / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, out / name)
        if inventory(out) != assets:
            raise Quarantine("Staged file mismatch")
        atomic(out / "connector.json", {**info, "assets": assets})
        record = {"id": ident, "manifest": digest(out / "connector.json")}
        out.rename(destination)
    return record


def pointer(folder, tag):
    if not TAG.fullmatch(tag):
        raise Review("Invalid tag")
    path = folder / "versions" / (tag + ".json")
    if not path.exists():
        return None
    data = parse(regular(folder, path).read_text())
    if data["tag"] != tag or data["version"] != 1:
        raise Quarantine("Invalid selection")
    return data


def activate(folder, tag, record):
    verify(folder, tag, record)
    path = folder / "versions" / (tag + ".json")
    old = pointer(folder, tag)
    if old and old["current"] == record:
        return
    previous = old["current"] if old else None
    if previous:
        try:
            verify(folder, tag, previous)
        except (OSError, Review, ValueError, KeyError):
            previous = None
    atomic(path, {"version": 1, "tag": tag, "current": record, "previous": previous})


def promote(staging, folder, tag, record):
    verify(staging, tag, record)
    initialize(folder)
    dest = folder / "builds" / record["id"]
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=folder / "builds", prefix=".copy-") as tmp:
            target = Path(tmp) / "new"
            shutil.copytree(staging / "builds" / record["id"], target)
            target.rename(dest)
    activate(folder, tag, record)
