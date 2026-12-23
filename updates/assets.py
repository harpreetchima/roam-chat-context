"""Capture the exact production output inside the offline build sandbox."""

import hashlib
import json
from pathlib import Path


def inventory(root):
    if root.resolve() != root or not root.is_dir():
        raise ValueError("Unsafe artifact root")
    files = {}
    for path in root.rglob("*"):
        if path.is_symlink():
            raise ValueError("Artifact contains a link")
        if path.is_dir():
            continue
        if path.stat().st_nlink != 1 or not path.is_file():
            raise ValueError("Artifact contains a non-regular or shared file")
        files[str(path.relative_to(root))] = hashlib.sha256(
            path.read_bytes()
        ).hexdigest()
    return files


if __name__ == "__main__":
    with Path(".git/web-assets.json").open("x") as out:
        json.dump(inventory(Path.cwd() / "apps/web/dist"), out, sort_keys=True)
