"""Offline tests. All publication and ledger writes are in temporary directories."""

import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError

import nightly as n
import publish as p
import source as s
from build import evidence, fingerprint


def item(i, tag=None, **fields):
    return dict(
        {
            "id": i,
            "url": n.API + "/" + str(i),
            "tag_name": tag or f"v0.1.18-nightly.20261219.{i}",
            "prerelease": True,
            "draft": False,
            "published_at": f"2026-12-19T10:{i:02d}:00Z",
            "target_commitish": "a" * 40,
        },
        **fields,
    )


class Queue(unittest.TestCase):
    @patch("sys.platform", "linux")
    def test_stage_failure_never_promotes_and_records_actionable_status(self):
        db = {"version": 1, "jobs": {}}
        meta = n.release(item(2, s.BASE))
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(n, "STATE", Path(tmp)),
            patch.object(n, "CACHE", Path(tmp)),
            patch.object(n, "LEDGER", Path(tmp) / "ledger.json"),
            patch.object(n, "installed_tag", return_value=s.BASE),
            patch.object(n, "by_tag", return_value=(meta, {})),
            patch.object(n, "resolve", return_value=meta["upstream"]),
            patch.object(n.build, "build", side_effect=s.Review("Source conflict")),
            patch.object(n, "notify"),
            patch.object(n, "finish") as finish,
        ):
            self.assertEqual(n.check(db, Mock(action="prepare", tag=s.BASE)), 1)
            finish.assert_not_called()
            job = n.load()["jobs"][s.BASE]
            self.assertEqual(job["status"], "needs-review")
            self.assertIn("Source conflict", job["reason"])

    def test_recovery_notice_when_desktop_arrived_before_its_build(self):
        job = n.release(item(1, s.FIRST))
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(n, "STATE", Path(tmp)),
            patch.object(n, "CACHE", Path(tmp)),
            patch.object(n, "LIVE", Path(tmp) / "live"),
            patch.object(n, "LEDGER", Path(tmp) / "ledger.json"),
            patch.object(n, "resolve", return_value=job["upstream"]),
            patch.object(n.build, "build"),
            patch.object(n, "desktop_shell"),
            patch.object(n, "notify") as notice,
            patch.object(
                n, "finish", return_value={"status": "ready", "activeFolder": True}
            ),
        ):
            n.run_job({"version": 1, "jobs": {s.FIRST: job}}, job, True, s.FIRST)
            notice.assert_called_once()
            self.assertIn(str(n.LIVE), notice.call_args.args[1])

    def test_filter_and_source(self):
        for bad in [
            item(1, draft=True),
            item(2, prerelease=False),
            item(3, "v0.1.22"),
            item(4, "../escape"),
            item(5, published_at=None),
            item(6, "v1.0.0-preview.20261219.7"),
        ]:
            self.assertIsNone(n.release(bad))
        with self.assertRaises(s.Review):
            n.release(item(7, url="https://other.example/7"))

    def test_discovery_resume_and_priority(self):
        db = {"jobs": {}}
        feed = Mock(
            side_effect=[
                ([item(2), item(1, s.FIRST)], "e1"),
                (None, "e1"),
                ([item(i) for i in range(23, 3, -1)], "e2"),
                ([item(3), item(2)], None),
            ]
        )
        n.discover(db, s.FIRST, feed)
        self.assertEqual(set(db["jobs"]), {s.FIRST, item(2)["tag_name"]})
        n.discover(db, s.FIRST, feed)
        self.assertEqual(len(db["jobs"]), 2)
        self.assertEqual(feed.call_args.args[1], "e1")
        n.discover(db, s.FIRST, feed)
        self.assertEqual(len(db["jobs"]), 23)
        self.assertEqual(db["etag"], "e2")
        self.assertEqual(db["checkpoint"], 23)
        queue = n.pending(db, s.FIRST, 100)
        self.assertEqual([j["tag"] for j in queue], [s.FIRST])

    def test_initial_history_and_installed_after_304(self):
        db = {"jobs": {}}
        n.discover(db, None, lambda *_: ([item(3), item(2), item(1)], "e"))
        self.assertEqual(len(db["jobs"]), 1)
        with patch.object(n, "by_tag", return_value=(n.release(item(1, s.FIRST)), {})):
            n.discover(db, s.FIRST, lambda *_: (None, "e"))
        self.assertIn(s.FIRST, db["jobs"])

    def test_offline_checkpoint_and_backoff(self):
        db = {"jobs": {}, "checkpoint": 1}
        feed = Mock(
            side_effect=[([item(i) for i in range(22, 2, -1)], "e2"), s.Retry()]
        )
        with self.assertRaises(s.Retry):
            n.discover(db, None, feed)
        self.assertEqual(db, {"jobs": {}, "checkpoint": 1})
        with (
            patch(
                "urllib.request.urlopen",
                side_effect=HTTPError(n.API, 429, "", {"Retry-After": "1200"}, None),
            ),
            self.assertRaises(s.Retry) as error,
        ):
            n.request("")
        self.assertGreater(error.exception.after, n.time.time() + 1190)

    @patch.object(Path, "is_file", return_value=True)
    @patch.object(p, "pointer", return_value={"current": {"id": "a" * 64}})
    def test_unchanged_and_blocked_jobs_do_not_repeat(self, pointer, is_file):
        db = {"jobs": {}}
        n.discover(db, None, lambda *_: ([item(4, s.BASE)], "x"))
        job = db["jobs"][s.BASE]
        job["record"] = {"id": "a" * 64}
        for status in ["needs-review", "quarantined", "ready", "retryable"]:
            job.update(status=status, nextTry=10, inputs=fingerprint(s.BASE))
            self.assertFalse(n.pending(db, s.BASE, 9))
        self.assertEqual(n.pending(db, s.BASE, 10), [job])

    @patch("sys.platform", "linux")
    def test_eleven_skipped_releases_dry_run_upgrade_and_explicit_preparation(self):
        db = {"jobs": {}, "checkpoint": 1}
        feed = [item(i) for i in range(12, 1, -1)] + [item(1, s.FIRST)]
        n.discover(db, s.FIRST, lambda *_: (feed, "next"))
        self.assertEqual(len(db["jobs"]), 12)
        current = db["jobs"][s.FIRST]
        upcoming = feed[0]["tag_name"]
        current.update(
            status="ready",
            activeFolder=True,
            inputs=fingerprint(s.FIRST),
            record={"id": "a" * 64},
        )
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(n, "STATE", Path(tmp)),
            patch.object(n, "discover"),
            patch.object(n, "save") as save,
            patch.object(n, "installed_tag", return_value=s.FIRST) as installed,
            patch.object(n, "LIVE", Path(tmp) / "live"),
            patch.object(
                p, "pointer", return_value={"current": current["record"]}
            ) as pointer,
            patch.object(n, "run_job") as build,
            patch.object(n, "by_tag", return_value=(n.release(feed[0]), feed[0])),
            redirect_stdout(io.StringIO()) as out,
        ):
            manifest = n.LIVE / "builds" / current["record"]["id"] / "connector.json"
            manifest.parent.mkdir(parents=True)
            manifest.touch()
            n.check(db, Mock(action="check", dry_run=True))
            self.assertEqual(json.loads(out.getvalue())["wouldPrepare"], [])
            save.assert_not_called()
            n.check(db, Mock(action="check", dry_run=False))
            build.assert_not_called()
            manifest.unlink()
            self.assertEqual(n.pending(db, s.FIRST, 1), [current])
            pointer.return_value = None
            n.check(db, Mock(action="check", dry_run=False))
            build.assert_called_once_with(db, current, False, s.FIRST)
            pointer.return_value = {"current": {}}
            build.reset_mock()
            n.check(db, Mock(action="prepare", tag=upcoming))
            build.assert_called_once_with(db, db["jobs"][upcoming], False, s.FIRST)
            build.reset_mock()
            installed.return_value = upcoming
            n.check(db, Mock(action="check", dry_run=False))
            build.assert_called_once_with(db, db["jobs"][upcoming], False, upcoming)
            self.assertEqual(db["checkpoint"], 12)

    @patch("sys.platform", "linux")
    def test_auto_selects_only_installed_and_rejects_stale_inputs(self):
        current = {"tag": s.FIRST, "status": "ready", "inputs": fingerprint(s.FIRST)}
        db = {"jobs": {s.FIRST: current, s.BASE: dict(current, tag=s.BASE)}}
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(n, "STATE", Path(tmp)),
            patch.object(n, "CACHE", Path(tmp)),
            patch.object(n, "load", return_value=db),
            patch.object(n, "installed_tag", return_value=s.FIRST),
            patch.object(n, "reuse") as reuse,
            patch("sys.argv", ["nightly.py", "auto"]),
            redirect_stdout(io.StringIO()),
        ):
            self.assertEqual(n.main(), 0)
            reuse.assert_called_once_with(db, current, True, s.FIRST)
            current["inputs"] = "stale"
            with self.assertRaises(s.Review):
                n.main()
            self.assertEqual(n.pending(db, s.FIRST, 0), [current])
            self.assertEqual(reuse.call_count, 1)

    def test_second_updater_cannot_enter(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(n, "STATE", Path(tmp)),
            patch.object(n, "CACHE", Path(tmp)),
            patch("sys.argv", ["nightly.py", "check"]),
            (Path(tmp) / "lock").open("a") as lock,
            patch.object(n, "check") as check,
        ):
            n.fcntl.flock(lock, n.fcntl.LOCK_EX)
            self.assertEqual(n.main(), 75)
            check.assert_not_called()

    def test_moved_tag_and_deduplication(self):
        db = {"jobs": {}}
        n.discover(db, None, lambda *_: ([item(1, s.FIRST)], "x"))
        job = db["jobs"][s.FIRST]
        job.update(base="a" * 40)
        n.discover(
            db, None, lambda *_: ([item(1, s.FIRST, target_commitish="b" * 40)], "y")
        )
        self.assertEqual(job["status"], "quarantined")
        with patch("subprocess.run", return_value=Mock(returncode=0)) as run:
            n.notify(job, "Moved")
            n.notify(job, "Moved")
        run.assert_called_once()


class Changes(unittest.TestCase):
    def test_new_files_are_complete_and_tracked(self):
        files = {
            str(path.relative_to(s.ROOT))
            for path in (s.ROOT / "frontend").rglob("*")
            if path.is_file()
        }
        sources = {str(path.relative_to(s.ROOT)) for path in s.OVERLAY.values()}
        self.assertEqual(
            sources, files | {"helper/wire.ts", "helper/access.ts", "helper/token.ts"}
        )
        self.assertEqual(len(sources), 13)
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp).resolve()
            s.git(work, "init", "-q")
            s.overlay(work)
            self.assertEqual(set(s.git(work, "ls-files").splitlines()), set(s.OVERLAY))
            for name, src in s.OVERLAY.items():
                self.assertEqual((work / name).read_bytes(), src.read_bytes())

    def test_baseline_and_mentions_import_follow_the_release(self):
        name = s.WEB + "roam/references.test.ts"
        for tag, base in (
            (s.STABLE, s.FIRST),
            (s.STABLE_17, s.STABLE_17),
            (s.FIRST, s.FIRST),
            (s.BASE, s.BASE),
            ("v0.1.17-nightly.20261217.6373", s.BASE),
            ("v0.1.18-nightly.20261219.6491", s.BASE),
            (s.NIGHTLY_6504, s.NIGHTLY_6504),
            ("v0.1.18-nightly.20261220.10000", s.NIGHTLY_6504),
            ("v0.1.19-nightly.20261221.1", s.NIGHTLY_6504),
        ):
            with self.subTest(tag=tag), tempfile.TemporaryDirectory() as tmp:
                self.assertEqual(s.baseline_for(tag), base)
                work = Path(tmp).resolve()
                s.git(work, "init", "-q")
                s.overlay(work, tag)
                expected = s.OVERLAY[name].read_text()
                if base in (s.STABLE_17, s.NIGHTLY_6504):
                    expected = expected.replace(
                        '"../composer-editor-mentions"',
                        '"@t3tools/client-runtime/composer-editor/mentions"',
                    )
                self.assertEqual((work / name).read_text(), expected)

    def test_reject_overlay_collision_before_any_writes(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp).resolve()
            target = work / "apps/web/src/roam/wire.ts"
            target.parent.mkdir(parents=True)
            target.write_text("upstream")
            with self.assertRaises(s.Review):
                s.overlay(work)
            self.assertEqual(target.read_text(), "upstream")
            self.assertFalse((target.parent / "client.ts").exists())
            target.unlink()
            target.parent.rmdir()
            target.parent.symlink_to(work)
            with self.assertRaises(s.Review):
                s.overlay(work)
            self.assertFalse((work / "client.ts").exists())

    def test_nested_tsx_change_invalidates_ready_build(self):
        import build

        original = fingerprint(s.BASE)
        module = s.ROOT / "frontend/roam/Composer.tsx"
        actual = build.digest

        def altered(path):
            return "0" * 64 if path == module else actual(path)

        with patch.object(build, "digest", side_effect=altered):
            self.assertNotEqual(original, fingerprint(s.BASE))

    @patch("sys.platform", "linux")
    def test_reject_stable_desktop(self):
        with (
            patch(
                "subprocess.run", return_value=Mock(returncode=0, stdout="t3 v0.1.18")
            ),
            self.assertRaises(s.Review),
        ):
            n.installed_tag()

    def test_only_translation_additions(self):
        old = '{"a":1}'
        add = '{"a":1,"b":"value"}'
        target = '{"a":2,"c":3}'
        result = s.merge_catalog(old, add, target)
        self.assertEqual(s.parse(result), {"a": 2, "c": 3, "b": "value"})
        self.assertEqual(s.merge_catalog(old, add, result), result)
        for changed in ['{"a":3}', "{}", '{"a":1,"a":1}']:
            with self.assertRaises(s.Review):
                s.merge_catalog(old, changed, target)
        with self.assertRaises(s.Review):
            s.merge_catalog(old, add, '{"b":"collision"}')

    def test_composer_wrapper_preserves_pointer_edits_and_refuses_ambiguity(self):
        pad = " " * 16
        raw = "\n".join(
            pad + part
            for part in [
                s.ACTIONS,
                "  <ComposerPromptEditor",
                "    onClick={upstreamAction}",
                "  />",
                s.END_ACTIONS,
                "{showMobilePendingAnswerActions ? (",
            ]
        )
        wrapped = s.wrap_editor(raw)
        self.assertEqual(wrapped.count("<RoamDraft"), 1)
        self.assertIn("onClick={upstreamAction}", wrapped)
        for bad in (
            raw + raw,
            raw.replace("ComposerPromptEditor", "Editor"),
            wrapped,
            raw.replace(s.END_ACTIONS, ""),
        ):
            with self.assertRaises(s.Review):
                s.wrap_editor(bad)

    def test_trigger_edits_require_each_declaration_exactly_once(self):
        before = 'import { detectComposerTrigger, type ComposerTrigger } from "@t3tools/shared/composerTrigger";'
        exported = """export {
  detectComposerTrigger,
  type ComposerTrigger,
  type ComposerTriggerKind,
} from "@t3tools/shared/composerTrigger";"""
        text = before + "\n" + exported + "\n// upstream command"
        self.assertTrue(s.extend_triggers(text).endswith("// upstream command"))
        for bad in (
            before,
            exported,
            "// " + text,
            text + "\n" + before,
            text + "\n" + exported,
        ):
            with self.assertRaises(s.Review):
                s.extend_triggers(bad)

    def test_pinned_patches_and_incomplete_tests(self):
        for tag in s.PINS:
            self.assertEqual(
                s.paths(s.patch(tag)),
                s.UPSTREAM - ({s.TRIGGERS} if tag == s.NIGHTLY_6504 else set()),
            )
        with tempfile.TemporaryDirectory() as temp:
            log = Path(temp) / "log"
            log.write_text("PASS complete verification")
            with self.assertRaises(s.Review):
                evidence(log, s.BASE)


class Publication(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.work = self.root / "work"
        self.folder = self.root / "prepared"
        self.dist = self.work / "apps/web/dist"
        (self.dist / "assets").mkdir(parents=True)
        (self.dist / "assets/main.js").write_text("main")
        self.a = self.stage("a")
        p.activate(self.folder, s.FIRST, self.a)

    def stage(self, letter, tag=s.FIRST):
        ident = letter * 64
        (self.dist / "index.html").write_text(
            f'<script type="module" src="/builds/{ident}/assets/main.js"></script>'
        )
        p.atomic(self.work / ".git/web-assets.json", p.inventory(self.dist))
        return p.stage(
            self.folder,
            self.work,
            {
                "version": 1,
                "base": "f" * 40,
                "id": ident,
                "tag": tag,
                "protocol": 2,
                "catalog": 2,
                "checks": {"web": 265},
                "sourceDigest": "b" * 64,
                "lockSha256": "c" * 64,
                "patchSha256": "d" * 64,
            },
        )

    def test_modified_production_output_cannot_be_staged(self):
        info = p.verify(self.folder, s.FIRST, self.a)
        (self.dist / "assets/main.js").write_text("changed after build")
        with self.assertRaises(s.Quarantine):
            p.stage(self.root / "other", self.work, info)
        self.assertEqual(p.pointer(self.folder, s.FIRST)["current"], self.a)

    def test_recheck_inputs_after_packaged_test_before_moving_pointer(self):
        info = p.verify(self.folder, s.FIRST, self.a)
        log = self.root / "receipt.log"
        (self.work / ".git/frontend.patch").write_text("patch")
        info["patchSha256"] = s.digest(self.work / ".git/frontend.patch")
        with (
            patch.object(n, "STATE", self.root),
            patch.object(n, "CACHE", self.root),
            patch.object(n, "LIVE", self.folder),
            patch.object(n, "packaged") as desktop,
            patch.object(n, "resolve", return_value=info["base"]),
            patch.object(n, "installed_tag", return_value=s.FIRST),
            patch.object(n.build, "evidence", return_value=info["checks"]),
            patch.object(
                n.build, "fingerprint", side_effect=[info["sourceDigest"], "changed"]
            ),
            patch.object(p, "promote") as promote,
            self.assertRaises(s.Retry),
        ):
            n.finish(self.work, info, log, None, True, s.FIRST)
        desktop.assert_called_once()
        promote.assert_not_called()
        self.assertEqual(p.pointer(self.folder, s.FIRST)["current"], self.a)

    def test_rollback_remains_blocked_after_next_feed(self):
        tag = s.FIRST
        b = self.stage("b")
        p.activate(self.folder, tag, b)
        job = {
            "tag": tag,
            "record": b,
            "activeFolder": True,
            "status": "ready",
            "releaseId": 1,
        }
        db = {"version": 1, "jobs": {tag: job}}
        with (
            patch("sys.platform", "linux"),
            patch.object(n, "STATE", self.root),
            patch.object(n, "LIVE", self.folder),
            patch.object(n, "LEDGER", self.root / "ledger.json"),
        ):
            n.save(db)
            self.assertEqual(n.dispatch(Mock(action="rollback", tag=tag)), 0)
            restored = n.load()
            n.discover(restored, tag, lambda *_: ([item(2), item(1, tag)], "new"))
            self.assertEqual(p.pointer(self.folder, tag)["current"], self.a)
            self.assertEqual(restored["jobs"][tag]["status"], "needs-review")
            self.assertEqual(n.pending(restored, tag, 10), [])

    def test_stale_or_wrong_receipt_cannot_be_promoted(self):
        job = {
            "tag": s.FIRST,
            "record": self.a,
            "activeFolder": False,
            "inputs": "stale",
        }
        with (
            patch.object(n, "STAGING", self.folder),
            patch.object(p, "promote") as promote,
        ):
            with self.assertRaises(s.Quarantine):
                n.reuse({}, job, True, s.FIRST)
            job["record"] = self.stage("b")
            with self.assertRaises(s.Quarantine):
                n.reuse({}, job, True, s.FIRST)
            promote.assert_not_called()

    def test_pointer_last_and_root_untouched(self):
        before = (self.folder / "index.html").stat()
        b = self.stage("b")
        with (
            patch("os.replace", side_effect=OSError("disk full")),
            self.assertRaises(OSError),
        ):
            p.activate(self.folder, s.FIRST, b)
        self.assertEqual(p.pointer(self.folder, s.FIRST)["current"], self.a)
        p.activate(self.folder, s.FIRST, b)
        p.activate(self.folder, s.FIRST, b)
        self.assertEqual(p.pointer(self.folder, s.FIRST)["previous"], self.a)
        self.assertEqual(
            (self.folder / "index.html").stat().st_mtime_ns, before.st_mtime_ns
        )

    def test_reject_symlinks_and_corrupt_files(self):
        (self.dist / "link").symlink_to("/etc/passwd")
        with self.assertRaises(s.Review):
            self.stage("b")
        (self.folder / "builds" / self.a["id"] / "assets/main.js").write_text(
            "modified"
        )
        with self.assertRaises(s.Quarantine):
            p.verify(self.folder, s.FIRST, self.a)
        with self.assertRaises(s.Review):
            p.promote(self.folder, self.root / "live", s.FIRST, self.a)
        self.assertFalse((self.root / "live").exists())

    def test_version_isolation_and_wrong_receipt(self):
        b = self.stage("b", s.BASE)
        p.activate(self.folder, s.BASE, b)
        with self.assertRaises(s.Quarantine):
            p.activate(self.folder, s.FIRST, b)
        self.assertEqual(p.pointer(self.folder, s.FIRST)["current"], self.a)
        with self.assertRaises(s.Quarantine):
            p.verify(self.folder, s.FIRST, {**self.a, "manifest": "0" * 64})
        with self.assertRaises(s.Review):
            p.pointer(self.folder, "../escape")


if __name__ == "__main__":
    unittest.main()
