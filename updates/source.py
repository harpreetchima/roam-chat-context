"""Pinned release inputs. Only disposable clones are ever modified."""

import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://github.com/pingdotgg/t3code.git"
STABLES = ("v0.1.16", "v0.1.17")
STABLE = STABLES[-1]
LEGACY_STABLE = STABLES[0]
NIGHTLY = re.compile(r"v[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]{8}\.[0-9]+")
TAG = re.compile(NIGHTLY.pattern + "|" + "|".join(map(re.escape, STABLES)))
SHA = re.compile("[a-f0-9]{40}")
FIRST = "v0.1.17-nightly.20261213.6145"
BASE = "v0.1.17-nightly.20261217.6360"
# Only reviewed inputs belong here. A newly built diff never becomes the next baseline.
PINS = {
    FIRST: (
        "4686cc9ca9418fbef01d95466be43f66f2df5b8d",
        "d318b494dd44e5eb67a084baa37ebc887221fe3eeb2f77a451f1d7d1dbe6dd9f",
        "6.2.17",
    ),
    BASE: (
        "e2f49af163ac82ee0a146140a24faa42372c9f8a",
        "7a1a0472e1db6fe7592741cbecfd14d2a904eda50d3a03d591354c82be704dc9",
        "6.3.1",
    ),
}
COMMITS = {tag: pin[0] for tag, pin in PINS.items()}
COMMITS.update(
    {
        "v0.1.16": "64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff",
        "v0.1.17": "7d83e0cad934e53da313b1e4e410695d9706669d",
    }
)

# Stable 0.1.16 can reuse the reviewed 6145 integration patch. Stable 0.1.17
# has four files that need a different patch from the reviewed 6360 baseline.
STABLE_PATCHES = {
    "v0.1.17": (
        "patches/stable-017.patch",
        "4280cad9f5664c5ac020ce1dbf1771c25d5046cdd8141c1355788df0d482de23",
    ),
}


def baseline_for(tag):
    if tag == LEGACY_STABLE:
        return FIRST
    if tag in STABLE_PATCHES:
        return BASE
    return tag if tag in PINS else BASE


I18N = "apps/web/src/i18n/translations/"
ROUTE = "apps/web/src/routeTree.gen.ts"
HOOK = "1b42fbfaa7e27775a8f4194b22533217ff9fa819c09ea1ca49ed0795602d960f"


class Review(Exception):
    """Blocked until upstream changes, tooling or local policy are reviewed."""


class Retry(Exception):
    """Transient failure. No output may be published."""


class Quarantine(Review):
    """A previously established identity no longer matches."""


def digest(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def patch(tag):
    if tag in PINS:
        path = ROOT / "patches" / f"t3code-{tag}-settings.1.patch"
        expected = PINS[tag][1]
    elif tag in STABLE_PATCHES:
        relative, expected = STABLE_PATCHES[tag]
        path = ROOT / relative
    else:
        raise Review("No reviewed integration patch for " + tag)
    if digest(path) != expected:
        raise Quarantine("Reviewed patch digest changed")
    return path


def git(repo, *args, env=None, transient=False):
    safe = {
        "PATH": "/usr/bin",
        "HOME": "/nonexistent",
        "LANG": "C",
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_CONFIG_GLOBAL": "/dev/null",
        **(env or {}),
    }
    result = subprocess.run(
        [
            "git",
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "protocol.ext.allow=never",
            *args,
        ],
        check=False,
        cwd=repo,
        env=safe,
        capture_output=True,
        timeout=240,
    )
    if result.returncode:
        if transient:
            raise Retry("Release source fetch failed")
        raise Review("Git step failed: " + args[0])
    return result.stdout.decode()


def resolve(tag):
    if not TAG.fullmatch(tag):
        raise Review("Invalid release tag")
    ref = "refs/tags/" + tag
    rows = git(ROOT, "ls-remote", "--tags", ORIGIN, ref, ref + "^{}", transient=True)
    refs = dict(line.split()[::-1] for line in rows.splitlines())
    sha = refs.get(ref + "^{}", refs.get(ref, ""))
    if not SHA.fullmatch(sha):
        raise Retry("Release tag is not available")
    if tag in COMMITS and sha != COMMITS[tag]:
        raise Quarantine("Pinned release tag moved")
    return sha


def checkout(work, tag, sha):
    if not TAG.fullmatch(tag) or not SHA.fullmatch(sha):
        raise Review("Invalid checkout identity")
    if any(work.iterdir()):
        raise Review("Refusing to use a nonempty checkout")
    git(work, "init", "-q")
    for version in dict.fromkeys([tag, baseline_for(tag)]):
        ref = "refs/tags/" + version
        git(
            work,
            "fetch",
            "-q",
            "--depth=1",
            "--no-tags",
            ORIGIN,
            ref + ":" + ref,
            transient=True,
        )
        actual = git(work, "rev-parse", ref + "^{commit}").strip()
        if (version == tag and actual != sha) or (
            version in COMMITS and actual != COMMITS[version]
        ):
            raise Quarantine("Fetched tag disagrees with pinned source")
    git(work, "checkout", "-q", "--detach", sha)


def unique(pairs):
    data = dict(pairs)
    if len(data) != len(pairs):
        raise Review("Duplicate JSON key")
    return data


def parse(raw):
    return json.loads(raw, object_pairs_hook=unique)


def merge_catalog(base, patched, raw):
    old, modified, target = map(parse, [base, patched, raw])
    if any(k not in modified or modified[k] != v for k, v in old.items()):
        raise Review("Translation patch changed upstream values")
    additions = []
    for key, value in modified.items():
        if key in old:
            continue
        if key in target and target[key] != value:
            raise Review("Translation key collision: " + key)
        if key not in target:
            additions.append(
                "  " + json.dumps(key) + ": " + json.dumps(value, ensure_ascii=False)
            )
    if not additions:
        return raw
    text = raw.rstrip().removesuffix("}").rstrip()
    result = text + (",\n" if target else "\n") + ",\n".join(additions) + "\n}\n"
    if parse(result) != {
        **target,
        **{k: v for k, v in modified.items() if k not in old},
    }:
        raise Review("Unexpected translation change")
    return result


def paths(recipe, count=43):
    files = re.findall(r"^diff --git c/(\S+) w/\1$", recipe.read_text(), re.MULTILINE)
    if len(files) != count or len(set(files)) != len(files):
        raise Review("Unexpected patch layout")
    return set(files)


COMPOSER = "apps/web/src/components/chat/ChatComposer.tsx"
ACTIONS = "<ComposerContextActionsContext value={composerContextActions}>"
END_ACTIONS = "</ComposerContextActionsContext>"


def wrap_editor(raw):
    """Keep upstream editor children byte-for-byte apart from one indentation level."""
    for anchor in (ACTIONS, END_ACTIONS, "<ComposerPromptEditor\n"):
        if raw.count(anchor) != 1:
            raise Review("Composer editor shape changed")
    if "<RoamDraft" in raw or "</RoamDraft>" in raw:
        raise Review("Composer draft already wrapped")
    pad = " " * 16
    opening = pad + ACTIONS + "\n"
    closing = pad + END_ACTIONS + "\n"
    left, start, rest = raw.partition(opening)
    children, end, right = rest.partition(closing)
    if (
        not start
        or not end
        or not children.startswith(pad + "  <ComposerPromptEditor\n")
        or not children.rstrip().endswith("/>")
        or not right.startswith(pad + "{showMobilePendingAnswerActions ? (")
    ):
        raise Review("Unexpected composer editor boundaries")
    lines = (start + children + end).splitlines(keepends=True)
    body = "".join("  " + line if line.strip() else line for line in lines)
    return (
        left
        + pad
        + "<RoamDraft value={roam.session}>\n"
        + body
        + pad
        + "</RoamDraft>\n"
        + right
    )


def merge_composer(work, base, env, tmp):
    # Peel only the verified wrapper from the reviewed diff. A merge-file conflict
    # on any other change still fails without writing a conflicted or partial file.
    old = git(work, "show", PINS[base][0] + ":" + COMPOSER)
    modified = git(work, "show", ":" + COMPOSER, env=env)
    dest = work / COMPOSER
    if dest.resolve() != dest:
        raise Review("Unsafe composer file")
    upstream = dest.read_text()

    def triggers(text):
        return [
            line.strip()
            for line in text.splitlines()
            if "detectComposerTrigger" in line
        ]

    if triggers(old) != triggers(upstream):
        raise Review("Review upstream composer trigger changes")
    wrapped = wrap_editor(old)
    start = wrapped.index("                <RoamDraft")
    end = wrapped.index("</RoamDraft>\n", start) + len("</RoamDraft>\n")
    original = old[start : len(old) - (len(wrapped) - end)]
    if modified.count(wrapped[start:end]) != 1:
        raise Review("Unrecognized draft wrapper in reviewed patch")
    peeled = modified.replace(wrapped[start:end], original)
    if wrap_editor(peeled) != modified:
        raise Review("Non-reversible composer edit")
    before, after = Path(tmp) / "before", Path(tmp) / "after"
    before.write_text(old)
    after.write_text(peeled)
    try:
        merged = git(work, "merge-file", "-p", str(dest), str(before), str(after))
    except Review as error:
        raise Review("Source conflicts: " + COMPOSER) from error
    dest.write_text(wrap_editor(merged))
    git(work, "add", "--", COMPOSER)


# Only these connector-owned paths can be created in an upstream checkout.
WEB = "apps/web/src/"
OVERLAY = {
    WEB + path: ROOT / "frontend" / path
    for path in (
        "roam/Composer.tsx",
        "roam/Inline.tsx",
        "roam/client.ts",
        "roam/draft.ts",
        "roam/references.test.ts",
        "roam/references.ts",
        "roam/transport.ts",
        "components/settings/RoamSettings.tsx",
        "routes/_chat.settings.roam.tsx",
    )
}
OVERLAY[WEB + "roam/wire.ts"] = ROOT / "helper/wire.ts"
OVERLAY[WEB + "roam/access.ts"] = ROOT / "helper/access.ts"


def overlay(work):
    # Check every destination before creating anything. Never replace an upstream file.
    for name, src in OVERLAY.items():
        dest = work / name
        if src.resolve() != src or not src.is_file():
            raise Review("Missing or redirected connector file: " + name)
        if dest.resolve() != dest or dest.exists() or dest.is_symlink():
            raise Review("Upstream path collision: " + name)
    for name, src in OVERLAY.items():
        dest = work / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        content = src.read_bytes()
        # The mentions module moved between the two reviewed releases.
        # Keep older nightlies and stable builds on the original web import.
        if (
            name == WEB + "roam/references.test.ts"
            and (
                work / "packages/client-runtime/src/composerEditor/mentions.ts"
            ).is_file()
            and not (work / (WEB + "composer-editor-mentions.ts")).is_file()
        ):
            legacy = b'from "../composer-editor-mentions"'
            if content.count(legacy) != 1:
                raise Review("Expected the original composer mentions import")
            content = content.replace(
                legacy, b'from "@t3tools/client-runtime/composer-editor/mentions"'
            )
        with dest.open("xb") as out:
            out.write(content)
    git(work, "add", "--", *OVERLAY)


def apply(work, tag, baseline=None):
    base = baseline or baseline_for(tag)
    recipe = patch(base)
    allowed = paths(recipe, 32)
    if allowed.intersection(OVERLAY):
        raise Review("Integration patch overlaps the source overlay")
    if (
        git(work, "status", "--porcelain")
        or git(work, "describe", "--tags", "--exact-match").strip() != tag
    ):
        raise Review("Expected a clean, exact release checkout")
    if base == tag:
        git(work, "apply", "--index", str(recipe))
    else:
        locales = {f for f in allowed if f.startswith(I18N)}
        if set(git(work, "ls-files", I18N).splitlines()) != locales:
            raise Review("Locale set changed")
        with tempfile.TemporaryDirectory() as temp:
            env = {"GIT_INDEX_FILE": temp + "/base"}
            git(work, "read-tree", PINS[base][0], env=env)
            git(work, "apply", "--cached", str(recipe), env=env)
            if base == BASE:
                merge_composer(work, base, env, temp)
            for f in sorted(locales):
                dest = work / f
                if dest.resolve() != dest:
                    raise Review("Redirected catalog path")
                dest.write_text(
                    merge_catalog(
                        git(work, "show", PINS[base][0] + ":" + f),
                        git(work, "show", ":" + f, env=env),
                        dest.read_text(),
                    )
                )
        if tag == LEGACY_STABLE:
            # 6145 already imports this hook for its MCP settings. Stable needs
            # the same import for useRoamAvailable but none of those MCP changes.
            name = WEB + "components/settings/useAvailableSettingsSearchItems.ts"
            dest = work / name
            if dest.resolve() != dest or not dest.read_text().startswith(
                "import { useMessages }"
            ):
                raise Review("Unexpected stable Settings imports")
            dest.write_text(
                'import { useAtomValue } from "@effect/atom-react";\n'
                + dest.read_text()
            )
            git(work, "add", "--", name)
        replaced = set()
        if tag in STABLE_PATCHES:
            stable_recipe = patch(tag)
            replaced = paths(stable_recipe, 4)
            if not replaced <= allowed:
                raise Review("Stable patch exceeds its baseline")
            git(work, "apply", "--index", str(stable_recipe))
        try:
            git(
                work,
                "apply",
                "--index",
                "--3way",
                "--exclude=" + I18N + "*",
                "--exclude=" + ROUTE,
                *(["--exclude=" + COMPOSER] if base == BASE else []),
                *("--exclude=" + path for path in sorted(replaced)),
                str(recipe),
            )
        except Review as error:
            unmerged = set(
                git(work, "diff", "--name-only", "--diff-filter=U").splitlines()
            )
            raise Review(
                "Source conflicts: "
                + ", ".join(sorted(unmerged & allowed) or ["inspect patch"])
            ) from error
    overlay(work)
    validate(work, base)
    return allowed.union(OVERLAY)


def validate(work, base):
    # Before granting the package manager network, accept only the installation
    # policy and package sources understood by this build recipe.
    if digest(work / ".pnpmfile.cjs") != HOOK:
        raise Review("Unreviewed pnpm hook")
    for name in (
        "package.json",
        "pnpm-workspace.yaml",
        "pnpm-lock.yaml",
        ".pnpmfile.cjs",
    ):
        if (work / name).resolve() != work / name:
            raise Review("Redirected package manager input")
    if (
        parse((work / "package.json").read_text()).get("packageManager")
        != "pnpm@12.26.0"
    ):
        raise Review("Package manager changed")
    if git(work, "ls-files", ".npmrc", "apps/*/.npmrc", "packages/*/.npmrc"):
        raise Review("Unexpected registry configuration")
    policy = yaml.safe_load((work / "pnpm-workspace.yaml").read_text())
    allowed = {
        "packages",
        "allowBuilds",
        "catalog",
        "overrides",
        "packageExtensions",
        "patchedDependencies",
        "strictPeerDependencies",
        "peerDependencyRules",
        "permissions",
        "publicHoistPattern",
        "minimumReleaseAgeExclude",
    }
    if policy.keys() - allowed:
        raise Review("Unreviewed package manager policy")
    lock = (work / "pnpm-lock.yaml").read_text()
    for line in lock.splitlines():
        field = line.strip()
        if (
            field.startswith("configDependencies:")
            and field != "configDependencies: {}"
        ):
            raise Review("Unsupported package manager extension")
        if re.fullmatch(
            r"resolution: \{directory: apps/mobile/modules/[a-z0-9-]+, type: directory\}",
            field,
        ):
            continue
        if field.startswith("resolution:") and (
            not field.startswith("resolution: {integrity: sha512-")
            or (
                "tarball:" in field
                and not re.search(
                    r"tarball: file:apps/(?:mobile|web)/deps/[\w.-]+\.tgz}", field
                )
            )
        ):
            raise Review("Unreviewed lockfile source")
    jose = PINS[base][2]
    if (
        parse((work / "apps/web/package.json").read_text())["dependencies"]["jose"]
        != jose
    ):
        raise Review("Unexpected web dependency")
    delta = git(work, "diff", "HEAD", "--", "pnpm-lock.yaml")
    changed = [
        s
        for s in delta.splitlines()
        if s.startswith(("+", "-")) and not s.startswith(("+++", "---"))
    ]
    if (
        changed
        != ["+      jose:", "+        specifier: " + jose, "+        version: " + jose]
        or f"  jose@{jose}:" not in lock
    ):
        raise Review("Unexpected lockfile changes")
    if (work / "apps/web/src/roam/wire.ts").read_bytes() != (
        ROOT / "helper/wire.ts"
    ).read_bytes():
        raise Review("Incompatible helper protocol")
