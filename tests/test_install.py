"""Exercise the installer against temporary XDG paths. Never call the real user manager."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NAME = "roam-chat-context-update"


class Installation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.units = self.home / "config/systemd/user"
        self.units.mkdir(parents=True)
        self.bin = self.home / "bin"
        self.bin.mkdir()
        self.env = {
            "HOME": str(self.home),
            "PATH": f"{self.bin}:/usr/bin:/bin",
            "XDG_RUNTIME_DIR": str(self.home / "runtime"),
            **{
                f"XDG_{key}_HOME": str(self.home / key.lower())
                for key in ("CONFIG", "STATE", "DATA", "CACHE")
            },
        }
        (self.home / "runtime").mkdir(mode=0o700)
        for tool, body in {
            "systemctl": 'echo "$*" >> "$HOME/invocations"',
            "t3": 'echo "t3 v0.0.0-nightly.20000101.1"',
            "node": 'echo "$HOME/bin/node"',
            "Xvfb": "exit 1",
            **(
                {
                    # Run the Linux timer logic on macOS with BSD utilities and
                    # a fake verifier. Linux still runs systemd-analyze itself.
                    "systemd-analyze": 'test "$2" = verify && test -f "$3" && test -f "$4"',
                    "mv": 'test "$1" = -T && ! test -d "$3" && /bin/mv "$2" "$3"',
                }
                if sys.platform == "darwin"
                else {}
            ),
        }.items():
            file = self.bin / tool
            file.write_text("#!/bin/sh\n" + body + "\n")
            file.chmod(0o700)
        self.timer = self.units / (NAME + ".timer")

    def call(self, *args, success=True):
        result = subprocess.run(
            [
                ROOT
                / (
                    "updates/service.sh"
                    if sys.platform == "darwin" and args[0] != "stage"
                    else "nightly.sh"
                ),
                *args,
            ],
            env=self.env,
            cwd=self.home,
            check=False,
            capture_output=True,
            text=True,
            timeout=20,
        )
        self.assertEqual(result.returncode == 0, success, result.stderr)

    def test_default_custom_pause_resume_and_disable(self):
        self.call("install")
        self.assertIn("OnCalendar=*-*-* 03:00:00", self.timer.read_text())
        self.assertNotIn("OnStartup", self.timer.read_text())
        self.call("install", "21:35")
        saved = self.timer.read_text()
        self.assertIn("OnCalendar=*-*-* 21:35:00", saved)
        self.assertIn("Persistent=yes", saved)
        self.assertIn(str(self.bin), self.timer.with_suffix(".service").read_text())
        self.call("install")
        self.assertEqual(self.timer.read_text(), saved)
        self.call("pause")
        self.call("resume")
        self.assertEqual(self.timer.read_text(), saved)
        self.call("disable")
        self.assertFalse(self.timer.exists())
        self.assertNotIn(
            "roam-chat-context.service", (self.home / "invocations").read_text()
        )

    def test_bad_times_never_touch_manager(self):
        for value in ("24:00", "03:60", "3:00", "08:00\nOnBootSec=1s", "", "hourly"):
            self.call("install", value, success=False)
        self.assertFalse(self.timer.exists())
        self.assertFalse((self.home / "invocations").exists())

    def test_preserves_foreign_units_and_refuses_symlinks(self):
        self.timer.write_text("# Someone else's service\n")
        for args in (("install",), ("disable",), ("pause",)):
            self.call(*args, success=False)
        self.assertEqual(self.timer.read_text(), "# Someone else's service\n")
        self.timer.unlink()
        self.timer.symlink_to(self.home / "missing")
        self.call("install", success=False)
        self.assertTrue(self.timer.is_symlink())
        self.assertFalse((self.home / "invocations").exists())

    def test_staging_cannot_publish_into_a_live_installation(self):
        state = self.home / "state/roam-chat-context-updater"
        state.mkdir(parents=True)
        (state / "automatic").write_text("{}")
        self.call(
            "stage",
            "v0.1.16" if sys.platform == "darwin" else "v0.0.0-nightly.20000101.1",
            success=False,
        )
        self.assertFalse((self.home / "data/roam-chat-context-frontend").exists())
