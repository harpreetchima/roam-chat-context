"""Local development tests never start T3 or download a dependency."""

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import dev
import source as s


class Dev(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.work = self.root / "source"
        self.work.mkdir()
        self.name = s.WEB + "roam/references.test.ts"
        self.src = self.root / "original.ts"
        self.src.write_text('import { x } from "../composer-editor-mentions";')
        self.dest = self.work / self.name
        self.dest.parent.mkdir(parents=True)
        self.dest.write_text("previous")
        self.state = {"tag": s.NIGHTLY_6504, self.name: s.digest(self.dest)}
        self.enterContext(patch.dict(s.OVERLAY, {self.name: self.src}, clear=True))

    def test_sync_uses_release_mapping_and_leaves_unchanged_files_alone(self):
        dev.sync(self.work, self.state)
        self.assertIn("@t3tools/client-runtime", self.dest.read_text())
        self.assertIn("../composer-editor-mentions", self.src.read_text())
        self.assertEqual(s.parse((self.root / "source.json").read_text()), self.state)
        before = self.dest.stat().st_ino
        dev.sync(self.work, self.state)
        self.assertEqual(self.dest.stat().st_ino, before)
        self.src.write_text(self.src.read_text() + "\n// saved")
        dev.sync(self.work, self.state)
        self.assertIn("saved", self.dest.read_text())

    def test_stop_on_deletion_redirect_or_conflict(self):
        self.dest.write_text("someone else's edit")
        with self.assertRaises(s.Review):
            dev.sync(self.work, self.state)
        self.assertEqual(self.dest.read_text(), "someone else's edit")
        self.dest.unlink()
        self.dest.symlink_to(self.src)
        with self.assertRaises(s.Review):
            dev.sync(self.work, self.state)
        self.dest.unlink()
        self.dest.write_text("previous")
        self.src.unlink()
        with self.assertRaises(s.Review):
            dev.sync(self.work, self.state)
        self.assertEqual(self.dest.read_text(), "previous")

    def test_interrupted_sync_does_not_overwrite_unrecorded_changes(self):
        with (
            patch.object(dev, "save", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            dev.sync(self.work, dict(self.state))
        with self.assertRaises(s.Review):
            dev.sync(self.work, self.state)

    def test_foreign_cache_never_replaced(self):
        sentinel = self.work / "unrelated"
        sentinel.touch()
        with self.assertRaises(s.Review):
            dev.prepare(self.root, s.BASE, {})
        self.assertTrue(sentinel.exists())
        redirect = self.root / "redirect"
        redirect.symlink_to(self.work)
        with self.assertRaises(s.Review):
            dev.prepare(redirect, s.BASE, {})

    def test_reuse_merged_catalog_but_reject_edits_after_preparation(self):
        tag = "v0.1.18-nightly.20261222.6640"
        original = self.root / "upstream"
        lang = s.I18N + "en.json"
        (original / lang).parent.mkdir(parents=True)
        (original / lang).write_text("{}")
        s.git(original, "init", "-q")
        s.git(original, "add", "--", lang)
        s.git(
            original,
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "-qm",
            "Fixture",
        )
        sha = s.git(original, "rev-parse", "HEAD").strip()

        def checkout(work, tag, sha):
            s.git(work, "clone", "-q", str(original), ".")

        def apply(work, tag):
            (work / lang).write_text('{"added":1}')
            s.overlay(work, tag)

        folder = self.root / "web"
        with (
            patch.object(s, "resolve", return_value=sha) as resolve,
            patch.object(s, "checkout", side_effect=checkout),
            patch.object(s, "apply", side_effect=apply),
            patch.object(dev, "install") as install,
        ):
            work, _ = dev.prepare(folder, tag, {})
            dev.prepare(folder, tag, {})
            (work / lang).write_text("local edit")
            with self.assertRaises(s.Review):
                dev.prepare(folder, tag, {})
            self.assertEqual((work / lang).read_text(), "local edit")
            resolve.assert_called_once()
            install.assert_called_once()

    def test_worktrees_get_distinct_servers_and_no_backend_overrides(self):
        with patch.dict(
            os.environ,
            VITE_HTTP_URL="inherited",
            VITE_WS_URL="inherited",
            T3CODE_HOME="private",
            T3CODE_DEV_SEED="1",
        ):
            a = dev.environment(self.root / "a/home")
            b = dev.environment(self.root / "b/home")
        self.assertNotEqual(a["T3CODE_DEV_INSTANCE"], b["T3CODE_DEV_INSTANCE"])
        self.assertEqual(a["T3CODE_DEV_SEED"], "0")
        self.assertFalse({"T3CODE_HOME", "VITE_HTTP_URL", "VITE_WS_URL"} & a.keys())
