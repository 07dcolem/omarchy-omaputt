"""State helper: atomic writes, symlink refusal, digest keep, inbox cap, paste timeout."""
import hashlib
import importlib.util
import io
import json
import os
import signal
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("omaputt_state", ROOT / "helpers" / "state.py")
STATE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(STATE)

CID = "abc123def456"


def invoke(argv, root, stdin=b""):
    old_in, old_out, old_err = sys.stdin, sys.stdout, sys.stderr
    in_buf = io.BytesIO(stdin)
    out_buf = io.BytesIO()
    err_buf = io.StringIO()
    wrapped_in = io.TextIOWrapper(in_buf, encoding="utf-8")
    wrapped_out = io.TextIOWrapper(out_buf, encoding="utf-8")
    sys.stdin = wrapped_in
    sys.stdout = wrapped_out
    sys.stderr = err_buf
    try:
        rc = STATE.main(list(argv), root=str(root))
        wrapped_out.flush()
    finally:
        sys.stdin = old_in
        sys.stdout = old_out
        sys.stderr = old_err
        wrapped_out.detach()
        wrapped_in.detach()
    return rc, out_buf.getvalue(), err_buf.getvalue()


def mode_of(path):
    return stat.S_IMODE(os.stat(path).st_mode)


class StateTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.home = Path(self._tmp.name)
        self.omarchy = self.home / ".local" / "state" / "omarchy"
        self.omarchy.mkdir(parents=True, mode=0o755)
        self.leaf = self.omarchy / "omaputt"

    def tearDown(self):
        self._tmp.cleanup()

    def test_read_creates_only_omaputt_leaf(self):
        self.assertFalse(self.leaf.exists())
        parent_modes = [mode_of(self.home / ".local"), mode_of(self.home / ".local" / "state"), mode_of(self.omarchy)]
        rc, out, err = invoke(["state.py", "read", "settings"], self.home)
        self.assertEqual(rc, 0, err)
        self.assertEqual(out, b"")
        self.assertTrue(self.leaf.is_dir())
        self.assertEqual(mode_of(self.leaf), 0o700)
        self.assertEqual(parent_modes, [mode_of(self.home / ".local"), mode_of(self.home / ".local" / "state"), mode_of(self.omarchy)])
        names = sorted(p.name for p in self.home.iterdir())
        self.assertEqual(names, [".local"])

    def test_settings_round_trip_modes(self):
        payload = b'{"version":1,"muted":true}'
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, payload)
        self.assertEqual(rc, 0, err)
        settings = self.leaf / "settings.json"
        self.assertEqual(settings.read_bytes(), payload)
        self.assertEqual(mode_of(settings), 0o600)
        self.assertEqual(mode_of(self.leaf), 0o700)
        lock = self.leaf / ".lock"
        self.assertTrue(lock.is_file())
        self.assertEqual(mode_of(lock), 0o600)
        self.assertFalse(lock.is_symlink())
        temps = [p.name for p in self.leaf.iterdir() if p.name.startswith(".tmp.")]
        self.assertEqual(temps, [])
        rc, out, err = invoke(["state.py", "read", "settings"], self.home)
        self.assertEqual(rc, 0, err)
        self.assertEqual(out, payload)
        ino = os.stat(lock).st_ino
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, payload)
        self.assertEqual(rc, 0, err)
        self.assertEqual(os.stat(lock).st_ino, ino)
        self.assertEqual(mode_of(lock), 0o600)

    def test_settings_symlink_is_not_followed(self):
        self.leaf.mkdir(mode=0o700)
        target = self.home / "outside.json"
        target.write_bytes(b"ORIGINAL")
        settings = self.leaf / "settings.json"
        settings.symlink_to(target)
        rc, out, err = invoke(["state.py", "read", "settings"], self.home)
        self.assertNotEqual(rc, 0)
        self.assertIn("REFUSED", err)
        self.assertNotIn(b"ORIGINAL", out)
        self.assertTrue(settings.is_symlink())
        self.assertEqual(target.read_bytes(), b"ORIGINAL")
        payload = b'{"version":1,"muted":false}'
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, payload)
        self.assertEqual(target.read_bytes(), b"ORIGINAL")
        self.assertNotEqual(target.read_bytes(), payload)
        if rc == 0:
            self.assertFalse(settings.is_symlink())
            self.assertEqual(settings.read_bytes(), payload)
        else:
            self.assertIn("REFUSED", err)
            self.assertTrue(settings.is_symlink())

    def test_symlinked_directory_component_refused(self):
        real = self.home / "real-omarchy"
        real.mkdir(mode=0o755)
        self.omarchy.rmdir()
        self.omarchy.symlink_to(real)
        payload = b'{"version":1}'
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, payload)
        self.assertNotEqual(rc, 0)
        self.assertIn("REFUSED", err)
        self.assertFalse((real / "omaputt").exists())
        self.assertEqual(list(real.iterdir()), [])

    def test_symlinked_leaf_refused(self):
        elsewhere = self.home / "elsewhere"
        elsewhere.mkdir(mode=0o755)
        self.leaf.symlink_to(elsewhere)
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, b'{"version":1}')
        self.assertNotEqual(rc, 0)
        self.assertIn("REFUSED", err)
        self.assertEqual(list(elsewhere.iterdir()), [])
        self.assertTrue(self.leaf.is_symlink())

    def test_oversize_stdin_leaves_no_partial(self):
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, b"x" * (STATE.MAX_SMALL + 1))
        self.assertNotEqual(rc, 0)
        self.assertIn("OVERSIZE", err)
        self.assertFalse(self.leaf.exists())
        rc, out, err = invoke(
            ["state.py", "write-course", CID], self.home, b"y" * (STATE.MAX_COURSE + 1)
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("OVERSIZE", err)
        self.assertFalse(self.leaf.exists())
        payload = b'{"version":1,"ok":true}'
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, payload)
        self.assertEqual(rc, 0, err)
        settings = self.leaf / "settings.json"
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, b"z" * (STATE.MAX_SMALL + 1))
        self.assertNotEqual(rc, 0)
        self.assertIn("OVERSIZE", err)
        self.assertEqual(settings.read_bytes(), payload)
        temps = [p.name for p in self.leaf.iterdir() if p.name.startswith(".tmp.")]
        self.assertEqual(temps, [])

    def test_course_id_refused(self):
        bad = ["", "short", "ABCDEFGHIJKL", "abc123def45", "abc123def4567", "abc-123def4", "abc123def45/"]
        for cid in bad:
            rc, out, err = invoke(["state.py", "write-course", cid], self.home, b'{"version":1}')
            self.assertNotEqual(rc, 0, cid)
        self.assertEqual(list(self.home.rglob("*.json")), [])

    def _write_course(self, body):
        return invoke(["state.py", "write-course", CID], self.home, body)

    def test_write_course_keeps_file_on_digest_mismatch(self):
        body = b'{"version":1,"name":"one"}'
        rc, out, err = self._write_course(body)
        self.assertEqual(rc, 0, err)
        stored = self.leaf / "courses" / (CID + ".json")
        self.assertEqual(stored.read_bytes(), body)
        self.assertEqual(mode_of(stored), 0o600)
        self.assertEqual(mode_of(self.leaf / "courses"), 0o700)
        index_path = self.leaf / "index.json"
        index = json.loads(index_path.read_text())
        self.assertEqual(index["courses"][CID], hashlib.sha256(body).hexdigest())
        index["courses"][CID] = "0" * 64
        fd = os.open(index_path, os.O_WRONLY | os.O_TRUNC)
        os.write(fd, json.dumps(index).encode("utf-8"))
        os.close(fd)
        self.assertEqual(mode_of(index_path), 0o600)
        rc, out, err = self._write_course(b'{"version":1,"name":"two"}')
        self.assertNotEqual(rc, 0)
        self.assertIn("kept existing course", err)
        self.assertEqual(stored.read_bytes(), body)

    def test_delete_without_matching_digest_keeps_file(self):
        body = b'{"version":1,"name":"keep"}'
        rc, out, err = self._write_course(body)
        self.assertEqual(rc, 0, err)
        stored = self.leaf / "courses" / (CID + ".json")
        index_path = self.leaf / "index.json"
        index = json.loads(index_path.read_text())
        index["courses"][CID] = "ab" * 32
        fd = os.open(index_path, os.O_WRONLY | os.O_TRUNC)
        os.write(fd, json.dumps(index).encode("utf-8"))
        os.close(fd)
        rc, out, err = invoke(["state.py", "delete-course", CID], self.home)
        self.assertNotEqual(rc, 0)
        self.assertIn("kept course", err)
        self.assertEqual(stored.read_bytes(), body)
        index = json.loads(index_path.read_text())
        del index["courses"][CID]
        fd = os.open(index_path, os.O_WRONLY | os.O_TRUNC)
        os.write(fd, json.dumps(index).encode("utf-8"))
        os.close(fd)
        rc, out, err = invoke(["state.py", "delete-course", CID], self.home)
        self.assertNotEqual(rc, 0)
        self.assertIn("kept course without a checksum", err)
        self.assertEqual(stored.read_bytes(), body)

    def test_list_inbox_skips_and_caps(self):
        rc, out, err = invoke(["state.py", "list-inbox"], self.home)
        self.assertEqual(rc, 0, err)
        self.assertEqual(out, b"[]")
        inbox = self.leaf / "inbox"
        self.assertTrue(inbox.is_dir())
        target = self.home / "secret.json"
        target.write_bytes(b"SECRET-BYTES")
        (inbox / "a-link.json").symlink_to(target)
        os.mkfifo(inbox / "a-fifo.json")
        (inbox / "a-dir.json").mkdir()
        (inbox / "notes.txt").write_text("leave me", encoding="utf-8")
        for i in range(60):
            fd = os.open(inbox / ("n%02d.json" % i), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.write(fd, b"{}")
            os.close(fd)
        before = sorted(os.listdir(inbox))
        rc, out, err = invoke(["state.py", "list-inbox"], self.home)
        self.assertEqual(rc, 0, err)
        self.assertEqual(sorted(os.listdir(inbox)), before)
        rows = json.loads(out.decode("utf-8"))
        names = [row["name"] for row in rows]
        self.assertEqual(len(names), 50)
        self.assertNotIn("a-link.json", names)
        self.assertNotIn("a-fifo.json", names)
        self.assertNotIn("a-dir.json", names)
        self.assertNotIn("notes.txt", names)
        self.assertNotIn("n50.json", names)
        self.assertTrue((inbox / "n50.json").is_file())
        self.assertTrue((inbox / "a-link.json").is_symlink())
        self.assertTrue(stat.S_ISFIFO(os.lstat(inbox / "a-fifo.json").st_mode))
        self.assertEqual(target.read_bytes(), b"SECRET-BYTES")

    def test_corrupt_settings_left_in_place(self):
        payload = b'{"version":1}'
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, payload)
        self.assertEqual(rc, 0, err)
        settings = self.leaf / "settings.json"
        corrupt = b"{not-json"
        fd = os.open(settings, os.O_WRONLY | os.O_TRUNC)
        os.write(fd, corrupt)
        os.close(fd)
        rc, out, err = invoke(["state.py", "read", "settings"], self.home)
        self.assertEqual(settings.read_bytes(), corrupt)
        self.assertEqual(out, corrupt)
        rc2, out2, err2 = invoke(["state.py", "read", "settings"], self.home)
        self.assertEqual(rc2, rc)
        self.assertEqual(out2, corrupt)
        self.assertEqual(settings.read_bytes(), corrupt)

    def test_existing_lock_wrong_mode_refused(self):
        self.leaf.mkdir(mode=0o700)
        lock = self.leaf / ".lock"
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_RDWR, 0o644)
        os.fchmod(fd, 0o644)
        os.close(fd)
        self.assertEqual(mode_of(lock), 0o644)
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, b'{"version":1}')
        self.assertEqual(rc, 3)
        self.assertIn("REFUSED", err)
        self.assertEqual(mode_of(lock), 0o644)
        self.assertFalse((self.leaf / "settings.json").exists())

    def test_paste_timeout_kills_child(self):
        script = self.home / "omaputt-wl-paste-sleeper"
        child_pid = self.home / "child.pid"
        parent_pid = self.home / "parent.pid"
        body = (
            "#!/bin/sh\n"
            "echo $$ > '%s'\n"
            "sh -c 'exec sleep 180' omaputt-wl-paste-sleeper-child &\n"
            "echo $! > '%s'\n"
            "exec sleep 180\n" % (parent_pid, child_pid)
        )
        old_umask = os.umask(0)
        try:
            fd = os.open(script, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o700)
        finally:
            os.umask(old_umask)
        os.write(fd, body.encode("utf-8"))
        os.close(fd)
        err_buf = io.StringIO()
        old_err = sys.stderr
        sys.stderr = err_buf

        def _alarm(signum, frame):
            raise TimeoutError("paste hung")

        previous = signal.signal(signal.SIGALRM, _alarm)
        signal.alarm(8)
        started = time.monotonic()
        try:
            rc = STATE.op_paste(wl_paste=str(script))
        finally:
            signal.alarm(0)
            signal.signal(signal.SIGALRM, previous)
            sys.stderr = old_err
        elapsed = time.monotonic() - started
        err = err_buf.getvalue()
        self.assertLess(elapsed, 8.0)
        self.assertNotEqual(rc, 0)
        self.assertTrue(child_pid.is_file(), "timeout path did not run wl-paste: " + err)
        time.sleep(0.3)
        for label, path in (("child", child_pid), ("parent", parent_pid)):
            pid = int(path.read_text().strip())
            alive = Path("/proc/%d" % pid).exists()
            self.assertFalse(alive, "%s %d still alive" % (label, pid))
        listed = subprocess.run(
            ["pgrep", "-af", "omaputt-wl-paste-sleeper"],
            capture_output=True,
            text=True,
        )
        self.assertNotIn(str(script), listed.stdout)
        self.assertNotIn("omaputt-wl-paste-sleeper-child", listed.stdout)


if __name__ == "__main__":
    unittest.main()
