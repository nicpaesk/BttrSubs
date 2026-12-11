"""Offline Whatbox launcher tests. No seedbox, account or downloads required."""
import hashlib
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import whatbox


class Whatbox(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.state = self.root / ".whatbox"
        self.state.mkdir(mode=0o700)
        self.env = self.root / ".env"

    def test_setup_keeps_secrets_and_uses_private_paths(self):
        with patch.multiple(whatbox, STATE=self.state, ENV=self.env,
                            ENABLED=self.state / "enabled", PID=self.state / "pid",
                            SOCKET=self.state / "bttr.sock"), \
                patch.object(whatbox, "fetch"), patch.object(subprocess, "run"):
            with self.assertRaises(SystemExit):
                whatbox.install("https://example.box.ca/invalid")
            whatbox.install("https://bttrsubs.example.box.ca")
            original = self.env.read_bytes()
            self.assertEqual(stat.S_IMODE(self.env.stat().st_mode), 0o600)
            self.assertIn(b"CONFIG_SECRET=", original)
            self.assertIn(b"ADDON_PASSWORD=", original)
            self.assertIn(b"CACHE_DIR=.whatbox/cache", original)
            whatbox.install(None)
            self.assertEqual(self.env.read_bytes(), original)
            env = whatbox.environment()
            self.assertEqual(env["BTTR_LISTEN_SOCKET"], str(self.state / "bttr.sock"))
            self.assertNotIn("OPENAI_API_KEY", env)

    def test_bad_archive_never_extracted(self):
        def simulate(args, **kwargs):
            self.assertEqual(args[0], "curl")
            Path(args[-2]).write_bytes(b"corrupt")
        with patch.object(whatbox, "STATE", self.state), patch.object(subprocess, "run", side_effect=simulate):
            with self.assertRaisesRegex(SystemExit, "checksum"):
                whatbox.fetch(self.state / "bin", "https://example.invalid", hashlib.sha256(b"good").hexdigest())
        self.assertEqual(list(self.state.iterdir()), [])

    @unittest.skipUnless(sys.platform == "linux" and shutil.which("node"), "Linux Node host required")
    def test_supervision(self):
        launcher = self.root / "scripts/whatbox.py"
        launcher.parent.mkdir()
        shutil.copyfile(whatbox.__file__, launcher)
        binary = self.state / whatbox.NODE.name / "bin/node"
        binary.parent.mkdir(parents=True)
        binary.symlink_to(shutil.which("node"))
        self.env.touch()
        server = self.root / "dist/server.js"
        server.parent.mkdir()
        server.write_text("""
const http = require("node:http");
const listener = http.createServer((req, res) => res.end('{"resources":["subtitles"]}'));
listener.listen(process.env.BTTR_LISTEN_SOCKET);
process.once("SIGTERM", () => listener.close());
""")
        def command(name):
            subprocess.run([sys.executable, launcher, name], check=True, timeout=20)
        pid = self.state / "server.pid"
        sock = self.state / "bttr.sock"
        # A reboot can leave an orphaned socket and an old pid file.
        with socket.socket(socket.AF_UNIX) as stale:
            stale.bind(str(sock))
        pid.write_text("0")
        (self.state / "enabled").touch()
        try:
            command("ensure")
            first = pid.read_text()
            command("start")
            self.assertEqual(pid.read_text(), first)
            self.assertTrue(sock.is_socket())
            self.assertEqual(sock.stat().st_mode & 0o077, 0)
            command("ensure")
            self.assertEqual(pid.read_text(), first)
            command("restart")
            self.assertNotEqual(pid.read_text(), first)
            command("status")
        finally:
            command("stop")
        command("ensure")
        self.assertFalse(pid.exists())
        self.assertFalse(sock.exists())
