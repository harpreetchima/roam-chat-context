"""Synthetic macOS fixtures. Never contact launchd, a real profile or Keychain."""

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
        release = {
            "tag_name": source.STABLE,
            "id": 42,
            "url": nightly.API + "/42",
            "prerelease": False,
            "draft": False,
            "published_at": "2026-12-12T12:02:00Z",
            "target_commitish": source.COMMITS[source.STABLE],
        }
        self.assertIsNone(nightly.release(release))
        self.assertEqual(nightly.release(release, stable=True)["tag"], source.STABLE)
        self.assertEqual(source.baseline_for(source.STABLE), source.FIRST)
        self.assertIsNone(nightly.release({**release, "prerelease": True}, stable=True))
        with self.assertRaises(source.Quarantine):
            nightly.release({**release, "target_commitish": "b" * 40}, stable=True)
        with (
            patch.object(
                source, "git", return_value="a" * 40 + "\trefs/tags/v0.1.16\n"
            ),
            self.assertRaises(source.Quarantine),
        ):
            source.resolve(source.STABLE)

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

    def test_stable_identity_and_exact_suite_inventory(self):
        import build

        for tag, other, total, queued, chat, markdown in [
            (source.STABLE, source.STABLE_17, 263, 19, 17, 71),
            (source.STABLE_17, source.STABLE, 311, 21, 25, 111),
        ]:
            with self.subTest(tag=tag), patch("sys.platform", "darwin"):
                self.assertTrue(source.TAG.fullmatch(tag))
                release = {
                    "tag_name": tag,
                    "id": 4,
                    "url": nightly.API + "/4",
                    "prerelease": False,
                    "draft": False,
                    "target_commitish": source.COMMITS[tag],
                    "published_at": "2026-12-19",
                }
                self.assertEqual(nightly.release(release, stable=True)["tag"], tag)
                self.assertIsNone(nightly.release(release))
                with self.assertRaises(source.Quarantine):
                    nightly.release(
                        {**release, "target_commitish": source.COMMITS[other]},
                        stable=True,
                    )
                with self.assertRaises(source.Review):
                    macos.desktop(tag, source.COMMITS[other])
                with tempfile.TemporaryDirectory() as tmp:
                    log = Path(tmp) / "fixture.log"
                    log.write_text(f"""PASS isolated macOS network and files
PASS profile t3code storage
PASS profile t3code enroll
PASS profile t3code-dev enroll
PASS profile t3code restore
PASS profile t3code-dev restore
Desktop credentials bypass environment proxies
Native approval binds one profile
manual codes expire
connection labels follow committed slots
# pass 23
Found no warnings, lint errors, or type errors
i18n catalogs match
RoamContext.integration.test.ts (6 tests)
Tests  6 passed (6)
roam/references.test.ts (11 tests)
SettingsSidebarNav.composition.browser.test.tsx (3 tests)
useQueuedRunEdit.browser.test.tsx ({queued} tests)
ChatView.browser.test.tsx ({chat} tests)
ChatMarkdown.browser.test.tsx ({markdown} tests)
roam/RoamChat.browser.test.tsx (3 tests)
Test Files  13 passed (13)
Tests  {total} passed ({total})
PASS complete verification
""")
                    self.assertEqual(build.evidence(log, tag)["web"], total)
                    with self.assertRaises(source.Review):
                        build.evidence(log, other)
                    complete = log.read_text()
                    for required in (
                        "Native approval binds one profile",
                        "roam/RoamChat.browser.test.tsx (3 tests)",
                    ):
                        log.write_text(complete.replace(required, ""))
                        with self.assertRaises(source.Review):
                            build.evidence(log, tag)

    @patch("sys.platform", "darwin")
    def test_mac_upgrade_only_migrates_the_trusted_loader(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp).resolve()
            loader = folder / "loader.js"
            entry = folder / "index.html"
            with patch.object(publish, "MAC_TAGS", (source.STABLE,)):
                publish.initialize(folder)
            old = loader.read_bytes()
            self.assertEqual(source.digest(loader), publish.OLD_MAC_LOADER)
            pointer = folder / "versions/v0.1.16.json"
            pointer.write_text("prior selection")
            with self.assertRaises(source.Review):
                publish.initialize(folder)
            with (
                patch.object(Path, "replace", side_effect=OSError("interrupted")),
                self.assertRaises(OSError),
            ):
                publish.initialize(folder, upgrade=True)
            self.assertEqual(loader.read_bytes(), old)
            entry.write_text("changed")
            with self.assertRaises(source.Review):
                publish.initialize(folder, upgrade=True)
            self.assertEqual(loader.read_bytes(), old)
            entry.write_bytes(publish.loader("index.html"))
            loader.write_bytes(old + b" ")
            with self.assertRaises(source.Review):
                publish.initialize(folder, upgrade=True)
            loader.write_bytes(old)
            entry.chmod(0o666)
            with self.assertRaises(source.Review):
                publish.initialize(folder, upgrade=True)
            entry.chmod(0o600)
            self.assertEqual(loader.read_bytes(), old)
            publish.initialize(folder, upgrade=True)
            publish.initialize(folder, upgrade=True)
            self.assertIn(
                b'tag !== "v0.1.16" && tag !== "v0.1.17"', loader.read_bytes()
            )
            self.assertEqual(pointer.read_text(), "prior selection")

    @patch("platform.machine", return_value="arm64")
    def test_installed_17_checks_matched_archive_and_cli(self, _machine):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp).resolve()
            bundle = app / "Contents"
            bundle.mkdir()
            (bundle / "Info.plist").write_bytes(
                plistlib.dumps(
                    {
                        "CFBundleShortVersionString": "0.1.17",
                        "CFBundleExecutable": "Fixture",
                    }
                )
            )
            with (
                patch.object(macos, "APP", app),
                patch.object(
                    macos, "digest", return_value=macos.ARCHIVES[source.STABLE_17]
                ) as digest,
                patch(
                    "subprocess.run",
                    return_value=Mock(returncode=0, stdout="t3 v0.1.17"),
                ) as run,
            ):
                self.assertEqual(macos.installed_tag(), source.STABLE_17)
                self.assertEqual(run.call_count, 3)
                digest.return_value = macos.ARCHIVES[source.STABLE]
                with self.assertRaises(source.Quarantine):
                    macos.installed_tag()
                with self.assertRaises(source.Review):
                    macos.desktop(source.STABLE)
                self.assertEqual(
                    source.baseline_for(source.STABLE_17), source.STABLE_17
                )

    def test_ledger_retains_both_mac_jobs_and_rejects_other_channels(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(nightly, "LEDGER", Path(tmp) / "db"),
        ):
            mac = {tag: {"tag": tag} for tag in source.MAC_TAGS}
            linux = {source.BASE: {"tag": source.BASE}}
            for platform, allowed, foreign in [
                ("darwin", mac, linux),
                ("linux", linux, mac),
            ]:
                with patch("sys.platform", platform):
                    nightly.save({"version": 1, "jobs": allowed})
                    self.assertEqual(nightly.load()["jobs"], allowed)
                    nightly.save({"version": 1, "jobs": allowed | foreign})
                    with self.assertRaises(source.Review):
                        nightly.load()

    def test_loader_version_guard_is_platform_specific(self):
        with patch("sys.platform", "darwin"):
            self.assertIn(b'tag !== "v0.1.16"', publish.loader("loader.js"))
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
            plist.write_bytes(
                plistlib.dumps(
                    {
                        "CFBundleShortVersionString": "0.1.16",
                        "CFBundleExecutable": "Fixture",
                    }
                )
            )
            ok = Mock(returncode=0)
            failed = Mock(returncode=1)
            with (
                patch.object(macos, "APP", app),
                patch.object(macos, "digest", return_value=macos.ASAR) as digest,
                patch("subprocess.run") as run,
            ):
                for sequence in (
                    [failed],
                    [ok, failed],
                    [ok, ok, Mock(returncode=0, stdout="t3 v0.1.17")],
                ):
                    run.side_effect = sequence
                    with self.assertRaises(source.Quarantine):
                        macos.desktop(source.STABLE)
                run.side_effect = [ok, ok]
                digest.return_value = "0" * 64
                with self.assertRaises(source.Quarantine):
                    macos.desktop(source.STABLE)
                run.reset_mock()
                plist.write_bytes(
                    plistlib.dumps({"CFBundleShortVersionString": "0.1.17"})
                )
                with self.assertRaises(source.Review):
                    macos.desktop(source.STABLE)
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
