"""Synthetic macOS fixtures. Never contact launchd, a real profile or Keychain."""

import json
import plistlib
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "updates"))
import mac_cli as cli
import macos
import nightly
import publish
import source


class Desktop(unittest.TestCase):
    def test_pinned_stable_release_separate_from_nightly_feed(self):
        for index, tag in enumerate(source.STABLES):
            release = {
                "tag_name": tag,
                "id": 42 + index,
                "url": nightly.API + "/" + str(42 + index),
                "prerelease": False,
                "draft": False,
                "published_at": "2026-12-12T12:02:00Z",
                "target_commitish": source.COMMITS[tag],
            }
            self.assertIsNone(nightly.release(release))
            self.assertEqual(nightly.release(release, stable=True)["tag"], tag)
            self.assertEqual(
                source.baseline_for(tag),
                source.FIRST if tag == source.LEGACY_STABLE else source.BASE,
            )
            self.assertIsNone(
                nightly.release({**release, "prerelease": True}, stable=True)
            )
            with self.assertRaises(source.Quarantine):
                nightly.release({**release, "target_commitish": "b" * 40}, stable=True)
            with (
                patch.object(
                    source,
                    "git",
                    return_value="a" * 40 + "\trefs/tags/" + tag + "\n",
                ),
                self.assertRaises(source.Quarantine),
            ):
                source.resolve(tag)

    @patch("sys.platform", "darwin")
    def test_manual_dry_run_does_not_discover_other_releases(self):
        with (
            patch.object(nightly, "installed_tag", return_value=source.STABLE),
            patch.object(nightly, "by_tag") as release,
            patch.object(
                nightly, "resolve", return_value=source.COMMITS[source.STABLE]
            ),
            patch.object(nightly, "discover") as discover,
            patch.object(nightly, "run_job") as job,
        ):
            nightly.check({"jobs": {}}, Mock(action="check", dry_run=True))
            release.assert_called_once_with(source.STABLE)
            discover.assert_not_called()
            job.assert_not_called()

    def test_loader_version_guard_is_platform_specific(self):
        with patch("sys.platform", "darwin"):
            guard = ("!" + json.dumps(source.STABLES) + ".includes(tag)").encode()
            self.assertIn(guard, publish.loader("loader.js"))
        with patch("sys.platform", "linux"):
            self.assertEqual(
                publish.loader("loader.js"), (ROOT / "updates/loader.js").read_bytes()
            )

    @patch("platform.machine", return_value="arm64")
    def test_bundle_checks_fail_closed(self, _machine):
        with tempfile.TemporaryDirectory() as temp:
            app = Path(temp).resolve()
            bundle = app / "Contents"
            bundle.mkdir()
            plist = bundle / "Info.plist"
            ok = Mock(returncode=0)
            failed = Mock(returncode=1)
            with patch.object(macos, "APP", app), patch("subprocess.run") as run:
                for tag in source.STABLES:
                    plist = app / "Contents" / "Info.plist"
                    plist.write_bytes(
                        plistlib.dumps(
                            {
                                "CFBundleShortVersionString": tag.removeprefix("v"),
                                "CFBundleExecutable": "Fixture",
                            }
                        )
                    )
                    with patch.object(
                        macos, "digest", return_value=macos.ASARS[tag]
                    ) as digest:
                        wrong = next(other for other in source.STABLES if other != tag)
                        for sequence in (
                            [failed],
                            [ok, failed],
                            [ok, ok, Mock(returncode=0, stdout="t3 " + wrong)],
                        ):
                            run.side_effect = sequence
                            with self.assertRaises(source.Quarantine):
                                macos.desktop()
                        run.side_effect = [ok, ok]
                        digest.return_value = "0" * 64
                        with self.assertRaises(source.Quarantine):
                            macos.desktop()
                    run.reset_mock()
                plist.write_bytes(
                    plistlib.dumps({"CFBundleShortVersionString": "0.1.18"})
                )
                with self.assertRaises(source.Review):
                    macos.desktop()
                run.assert_not_called()


class LaunchAgent(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.plist = self.root / "LaunchAgents/helper.plist"
        self.plist.parent.mkdir()
        self.data = self.root / "data"
        runtime = self.data / "runtime"
        self.ready = runtime / "roam-chat-context/ready"
        patches = patch.multiple(
            cli,
            PLIST=self.plist,
            DATA=self.data,
            RUNTIME=runtime,
            READY=self.ready,
            CODE=self.ready.with_name("authorize"),
        )
        patches.start()
        self.addCleanup(patches.stop)
        self.launch = self.enterContext(
            patch.object(cli, "launch", return_value=Mock(returncode=1))
        )

    def test_refuse_foreign_files_and_loaded_label(self):
        self.plist.write_bytes(plistlib.dumps({"Label": cli.LABEL}))
        with self.assertRaises(source.Review):
            cli.service("disable")
        self.plist.unlink()
        self.plist.symlink_to(self.root / "missing")
        with self.assertRaises(source.Review):
            cli.job(False)
        self.launch.assert_not_called()
        self.plist.unlink()
        self.launch.return_value = Mock(returncode=0, stdout="path = elsewhere\n")
        with self.assertRaises(source.Review):
            cli.service("install")
        self.launch.assert_called_once_with("print", cli.SERVICE, check=False)

    def test_reject_redirected_credentials_and_scheduling(self):
        self.data.symlink_to(self.root / "unrelated")
        with self.assertRaises(source.Review):
            cli.service("disable")
        with self.assertRaises(source.Review):
            cli.install("--daily")
        self.launch.assert_not_called()

    def test_code_is_only_passed_as_a_private_file(self):
        path = self.ready.with_name("authorize")
        path.parent.mkdir(parents=True)

        def send(*args):
            self.assertEqual(args, ("kill", "SIGUSR1", cli.SERVICE))
            path.write_text("test-only-value")

        self.launch.side_effect = send
        with (
            patch.object(cli, "job", return_value=True),
            patch.object(cli, "ready"),
            patch.object(cli, "verified"),
            patch("subprocess.run") as dialog,
        ):
            cli.service("connect")
        dialog.assert_called_once()
        self.assertEqual(
            dialog.call_args.args[0], ["/usr/bin/osascript", "-", str(path)]
        )
        self.assertTrue(dialog.call_args.kwargs["capture_output"])
        self.assertNotIn("test-only-value", str(dialog.call_args))

    def test_install_preserves_secrets_and_removal_only_forgets_pairing(self):
        with (
            patch.object(cli, "port"),
            patch.object(cli, "ready"),
            patch.object(cli, "verified"),
            patch("subprocess.run"),
            patch("shutil.which", return_value="/bin/node"),
        ):
            cli.service("install")
        self.launch.assert_called_with("bootstrap", cli.DOMAIN, str(self.plist))
        config = plistlib.loads(self.plist.read_bytes())
        self.assertTrue(cli.owned(config))
        self.assertEqual(
            set(config["EnvironmentVariables"]), {"XDG_STATE_HOME", "XDG_RUNTIME_DIR"}
        )
        self.assertEqual(config["Umask"], 0o077)
        self.assertNotIn("StartCalendarInterval", config)
        self.assertEqual(self.ready.parent.stat().st_mode & 0o777, 0o700)
        self.plist.chmod(0o600)
        (self.data / "profile.json").touch()
        (self.data / "graphs.json").touch()
        self.launch.return_value = Mock(
            returncode=0, stdout=(f"path = {self.plist}\nworking directory = {ROOT}\n")
        )
        cli.service("disable")
        self.launch.assert_called_with("bootout", cli.SERVICE)
        self.assertFalse(self.plist.exists())
        self.assertFalse((self.data / "profile.json").exists())
        self.assertTrue((self.data / "graphs.json").exists())
