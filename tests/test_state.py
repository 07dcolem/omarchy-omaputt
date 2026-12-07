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

    def _course_path(self):
        return self.leaf / "courses" / (CID + ".json")

    def _conflict_names(self):
        folder = self.leaf / "courses"
        if not folder.is_dir():
            return []
        return sorted(name for name in os.listdir(folder) if name.startswith(".conflict-"))

    def _listed_courses(self):
        rc, out, err = invoke(["state.py", "list-courses"], self.home)
        self.assertEqual(rc, 0, err)
        return json.loads(out.decode("utf-8"))

    def _put_bytes(self, path, data):
        fd = os.open(path, os.O_WRONLY | os.O_TRUNC | os.O_NOFOLLOW | os.O_CLOEXEC)
        try:
            os.write(fd, data)
            os.fchmod(fd, 0o600)
            os.fsync(fd)
        finally:
            os.close(fd)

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

    def test_failed_index_restores_old_course(self):
        original = b'{"version":1,"name":"one"}'
        rc, out, err = self._write_course(original)
        self.assertEqual(rc, 0, err)
        stored = self._course_path()
        index_digest = hashlib.sha256(original).hexdigest()

        def fail_index(dirfd, index):
            raise OSError("injected index failure")

        old = STATE._write_index
        STATE._write_index = fail_index
        try:
            rc, out, err = self._write_course(b'{"version":1,"name":"two"}')
        finally:
            STATE._write_index = old
        self.assertEqual(rc, 3, err)
        self.assertNotIn("conflict", err)
        self.assertEqual(stored.read_bytes(), original)
        self.assertEqual(mode_of(stored), 0o600)
        self.assertEqual(os.stat(stored).st_nlink, 1)
        self.assertFalse((self.leaf / "courses" / (".hold-" + CID)).exists())
        self.assertEqual(self._conflict_names(), [])
        index = json.loads((self.leaf / "index.json").read_text())
        self.assertEqual(index["courses"][CID], index_digest)
        nxt = b'{"version":1,"name":"three"}'
        rc, out, err = self._write_course(nxt)
        self.assertEqual(rc, 0, err)
        self.assertEqual(stored.read_bytes(), nxt)

    def test_failed_index_keeps_concurrent_replacement(self):
        original = b'{"version":1,"name":"one"}'
        rc, out, err = self._write_course(original)
        self.assertEqual(rc, 0, err)
        stored = self._course_path()
        concurrent = b'{"version":1,"name":"sync"}'
        seen = {}

        def fail_index(dirfd, index):
            folder = self.leaf / "courses"
            tmp = folder / (".tmp-test-" + os.urandom(4).hex())
            fd = os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
            try:
                os.fchmod(fd, 0o600)
                os.write(fd, concurrent)
                os.fsync(fd)
            finally:
                os.close(fd)
            os.rename(tmp, stored)
            st = os.stat(stored)
            seen["dev"] = st.st_dev
            seen["ino"] = st.st_ino
            raise OSError("injected index failure")

        old = STATE._write_index
        STATE._write_index = fail_index
        try:
            rc, out, err = self._write_course(b'{"version":1,"name":"two"}')
        finally:
            STATE._write_index = old
        self.assertEqual(rc, 3, err)
        self.assertIn("conflict:", err)
        st = os.stat(stored)
        self.assertEqual((st.st_dev, st.st_ino), (seen["dev"], seen["ino"]))
        self.assertEqual(stored.read_bytes(), concurrent)
        conflicts = self._conflict_names()
        self.assertEqual(len(conflicts), 1)
        self.assertIn(conflicts[0], err)
        self.assertTrue(conflicts[0].startswith(".conflict-" + CID + "-"))
        self.assertEqual((self.leaf / "courses" / conflicts[0]).read_bytes(), original)
        self.assertFalse((self.leaf / "courses" / (".hold-" + CID)).exists())
        listed = [row["name"] for row in self._listed_courses()]
        self.assertNotIn(conflicts[0], listed)
        self.assertTrue(all(not name.startswith(".") for name in listed))
        index = json.loads((self.leaf / "index.json").read_text())
        self.assertNotIn(".conflict", json.dumps(index))
        self.assertEqual(index["courses"][CID], hashlib.sha256(original).hexdigest())
        rc, out, err = self._write_course(b'{"version":1,"name":"three"}')
        self.assertEqual(rc, 3, err)
        self.assertIn("kept existing course", err)
        self.assertNotIn("hold in the way", err)
        self.assertEqual(stored.read_bytes(), concurrent)
        # The checksum still names the recorded course. A normal save works
        # once the live file matches it; the hidden conflict name does not block.
        self._put_bytes(stored, original)
        rc, out, err = self._write_course(b'{"version":1,"name":"three"}')
        self.assertEqual(rc, 0, err)
        self.assertEqual(stored.read_bytes(), b'{"version":1,"name":"three"}')
        self.assertEqual(self._conflict_names(), conflicts)
        listed = [row["name"] for row in self._listed_courses()]
        self.assertNotIn(conflicts[0], listed)

    def test_failed_index_keeps_inplace_replacement(self):
        original = b'{"version":1,"name":"one"}'
        rc, out, err = self._write_course(original)
        self.assertEqual(rc, 0, err)
        stored = self._course_path()
        concurrent = b'{"version":1,"name":"editor"}'
        seen = {}

        def fail_index(dirfd, index):
            fd = os.open(stored, os.O_WRONLY | os.O_TRUNC | os.O_NOFOLLOW | os.O_CLOEXEC)
            try:
                seen["dev"] = os.fstat(fd).st_dev
                seen["ino"] = os.fstat(fd).st_ino
                os.write(fd, concurrent)
                os.fchmod(fd, 0o600)
                os.fsync(fd)
            finally:
                os.close(fd)
            raise OSError("injected index failure")

        old = STATE._write_index
        STATE._write_index = fail_index
        try:
            rc, out, err = self._write_course(b'{"version":1,"name":"two"}')
        finally:
            STATE._write_index = old
        self.assertEqual(rc, 3, err)
        self.assertIn("conflict:", err)
        st = os.stat(stored)
        self.assertEqual((st.st_dev, st.st_ino), (seen["dev"], seen["ino"]))
        self.assertEqual(stored.read_bytes(), concurrent)
        conflicts = self._conflict_names()
        self.assertEqual(len(conflicts), 1)
        self.assertEqual((self.leaf / "courses" / conflicts[0]).read_bytes(), original)
        self.assertFalse((self.leaf / "courses" / (".hold-" + CID)).exists())
        listed = [row["name"] for row in self._listed_courses()]
        self.assertNotIn(conflicts[0], listed)

    def test_new_course_failed_index_removes_only_our_file(self):
        def fail_index(dirfd, index):
            raise OSError("injected index failure")

        old = STATE._write_index
        STATE._write_index = fail_index
        try:
            rc, out, err = self._write_course(b'{"version":1,"name":"new"}')
        finally:
            STATE._write_index = old
        self.assertEqual(rc, 3, err)
        self.assertNotIn("conflict", err)
        self.assertFalse(self._course_path().exists())
        self.assertEqual(self._conflict_names(), [])

    def test_new_course_failed_index_keeps_concurrent_file(self):
        concurrent = b'{"version":1,"name":"sync"}'
        seen = {}

        def fail_index(dirfd, index):
            folder = self.leaf / "courses"
            stored = folder / (CID + ".json")
            tmp = folder / (".tmp-test-" + os.urandom(4).hex())
            fd = os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
            try:
                os.fchmod(fd, 0o600)
                os.write(fd, concurrent)
                os.fsync(fd)
            finally:
                os.close(fd)
            os.rename(tmp, stored)
            st = os.stat(stored)
            seen["dev"] = st.st_dev
            seen["ino"] = st.st_ino
            raise OSError("injected index failure")

        old = STATE._write_index
        STATE._write_index = fail_index
        try:
            rc, out, err = self._write_course(b'{"version":1,"name":"new"}')
        finally:
            STATE._write_index = old
        stored = self._course_path()
        self.assertEqual(rc, 3, err)
        self.assertIn("conflict:", err)
        self.assertIn("left the course file in place", err)
        self.assertTrue(stored.is_file())
        st = os.stat(stored)
        self.assertEqual((st.st_dev, st.st_ino), (seen["dev"], seen["ino"]))
        self.assertEqual(stored.read_bytes(), concurrent)
        index_path = self.leaf / "index.json"
        if index_path.exists():
            index = json.loads(index_path.read_text())
            self.assertNotIn(CID, index.get("courses", {}))
        self.assertEqual(self._conflict_names(), [])

    def test_new_course_readback_mismatch_keeps_concurrent_file(self):
        concurrent = b'{"version":1,"name":"sync"}'
        real = STATE.publish_new

        def wrapped(dirfd, name, data):
            real(dirfd, name, data)
            tmp = ".tmp-test-" + os.urandom(4).hex()
            fd = os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=dirfd)
            try:
                os.fchmod(fd, 0o600)
                os.write(fd, concurrent)
                os.fsync(fd)
            finally:
                os.close(fd)
            os.rename(tmp, name, src_dir_fd=dirfd, dst_dir_fd=dirfd)

        STATE.publish_new = wrapped
        try:
            rc, out, err = self._write_course(b'{"version":1,"name":"new"}')
        finally:
            STATE.publish_new = real
        stored = self._course_path()
        self.assertEqual(rc, 3, err)
        self.assertIn("conflict:", err)
        self.assertTrue(stored.is_file())
        self.assertEqual(stored.read_bytes(), concurrent)
        index_path = self.leaf / "index.json"
        if index_path.exists():
            self.assertNotIn(CID, json.loads(index_path.read_text()).get("courses", {}))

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

    def test_hardlinked_lock_refused(self):
        dfd = STATE.plugin_dir(str(self.home))
        try:
            fd = STATE.open_lock(dfd)
            os.close(fd)
        finally:
            os.close(dfd)
        lock = self.leaf / ".lock"
        alias = self.leaf / ".lock-alias"
        os.link(lock, alias)
        self.assertEqual(lock.stat().st_nlink, 2)
        dfd = STATE.plugin_dir(str(self.home))
        try:
            with self.assertRaises(PermissionError):
                STATE.open_lock(dfd)
        finally:
            os.close(dfd)
        self.assertTrue(alias.is_file())
        self.assertEqual(lock.stat().st_nlink, 2)
        self.assertEqual(mode_of(lock), 0o600)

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
        real_popen = STATE.subprocess.Popen

        def popen(cmd, *args, **kwargs):
            argv = [str(script) if part == "/usr/bin/wl-paste" else part for part in cmd]
            return real_popen(argv, *args, **kwargs)

        STATE.subprocess.Popen = popen
        try:
            rc = STATE.op_paste()
        finally:
            STATE.subprocess.Popen = real_popen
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


def temps_under(path):
    if not path.exists():
        return []
    return [str(p) for p in path.rglob("*") if p.name.startswith(".tmp.")]


class LauncherTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.home = Path(self._tmp.name)
        self.omarchy = self.home / ".local" / "state" / "omarchy"
        self.omarchy.mkdir(parents=True, mode=0o755)
        self.leaf = self.omarchy / "omaputt"
        self.apps = self.home / ".local" / "share" / "applications"
        self.desktop = self.apps / "omaputt.desktop"

    def tearDown(self):
        self._tmp.cleanup()

    def on(self):
        return invoke(["state.py", "launcher-on"], self.home)

    def off(self):
        return invoke(["state.py", "launcher-off"], self.home)

    def test_on_writes_one_desktop_and_icons(self):
        share = self.home / ".local" / "share"
        share.mkdir(mode=0o700)
        share_mode = mode_of(share)
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        self.assertEqual(out, b"")
        self.assertEqual(mode_of(share), share_mode)
        self.assertEqual(mode_of(self.apps), 0o755)
        text = self.desktop.read_text()
        self.assertIn("Exec=/usr/bin/omarchy-shell io.github.07dcolem.omaputt openWindow\n", text)
        self.assertIn("Icon=omaputt\n", text)
        self.assertIn("X-OmaPutt-Managed=true\n", text)
        self.assertNotIn("sh -c", text)
        self.assertNotIn("%", text)
        self.assertEqual(mode_of(self.desktop), 0o644)
        png = self.home / ".local/share/icons/hicolor/256x256/apps/omaputt.png"
        svg = self.home / ".local/share/icons/hicolor/scalable/apps/omaputt.svg"
        self.assertTrue(png.is_file())
        self.assertTrue(svg.is_file())
        record = json.loads((self.leaf / "launcher.json").read_text())
        self.assertEqual(len(record["icons"]), 2)
        for row in record["icons"]:
            body = Path(row["path"]).read_bytes()
            self.assertEqual(hashlib.sha256(body).hexdigest(), row["sha256"])
        self.assertEqual(mode_of(self.leaf / "launcher.json"), 0o600)
        self.assertEqual(temps_under(self.home / ".local" / "share"), [])

    def test_on_on_is_idempotent(self):
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        st = os.stat(self.desktop)
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        st2 = os.stat(self.desktop)
        self.assertEqual(st.st_ino, st2.st_ino)
        self.assertEqual(st.st_size, st2.st_size)
        names = sorted(p.name for p in self.apps.iterdir())
        self.assertEqual(names, ["omaputt.desktop"])
        self.assertEqual(temps_under(self.home / ".local" / "share"), [])

    def test_recreate_when_missing(self):
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        self.desktop.unlink()
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        self.assertIn(b"X-OmaPutt-Managed=true", self.desktop.read_bytes())

    def test_off_off_is_noop(self):
        rc, out, err = self.off()
        self.assertEqual(rc, 0, err)
        self.assertFalse(self.apps.exists())
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        rc, out, err = self.off()
        self.assertEqual(rc, 0, err)
        self.assertFalse(self.desktop.exists())
        rc, out, err = self.off()
        self.assertEqual(rc, 0, err)
        self.assertFalse(self.desktop.exists())

    def test_refuses_foreign_desktop(self):
        self.apps.mkdir(parents=True)
        body = b"[Desktop Entry]\nType=Application\nName=Other\nExec=/usr/bin/true\n"
        self.desktop.write_bytes(body)
        rc, out, err = self.on()
        self.assertNotEqual(rc, 0)
        self.assertIn("Left the existing launcher file", err)
        self.assertEqual(self.desktop.read_bytes(), body)
        self.assertFalse((self.home / ".local/share/icons").exists())
        rc, out, err = self.off()
        self.assertNotEqual(rc, 0)
        self.assertEqual(self.desktop.read_bytes(), body)

    def test_refuses_desktop_symlink(self):
        self.apps.mkdir(parents=True)
        outside = self.home / "outside.desktop"
        outside.write_bytes(b"KEEP-DESKTOP")
        self.desktop.symlink_to(outside)
        rc, out, err = self.on()
        self.assertNotEqual(rc, 0)
        self.assertIn("Refused a symlink", err)
        self.assertEqual(outside.read_bytes(), b"KEEP-DESKTOP")
        self.assertTrue(self.desktop.is_symlink())
        self.assertFalse((self.home / ".local/share/icons").exists())

    def test_refuses_applications_symlink(self):
        share = self.home / ".local" / "share"
        share.mkdir(parents=True)
        outside = self.home / "outside-apps"
        outside.mkdir()
        self.apps.symlink_to(outside)
        rc, out, err = self.on()
        self.assertNotEqual(rc, 0)
        self.assertIn("Refused a symlink", err)
        self.assertEqual(list(outside.iterdir()), [])
        self.assertTrue(self.apps.is_symlink())
        rc, out, err = self.off()
        self.assertNotEqual(rc, 0)
        self.assertEqual(list(outside.iterdir()), [])
        self.assertTrue(self.apps.is_symlink())

    def test_icon_falls_back_when_name_is_taken(self):
        icon_dir = self.home / ".local/share/icons/hicolor/256x256/apps"
        icon_dir.mkdir(parents=True)
        foreign = icon_dir / "omaputt.png"
        blob = b"FOREIGN-ICON"
        foreign.write_bytes(blob)
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        self.assertEqual(foreign.read_bytes(), blob)
        self.assertFalse((icon_dir / "omaputt.svg").exists())
        plugin_png = icon_dir / "omaputt-plugin.png"
        self.assertTrue(plugin_png.is_file())
        self.assertNotEqual(plugin_png.read_bytes(), blob)
        text = self.desktop.read_text()
        self.assertIn("Icon=omaputt-plugin\n", text)
        self.assertNotIn("Icon=omaputt\n", text)

    def test_icons_symlink_is_not_followed(self):
        share = self.home / ".local" / "share"
        share.mkdir(parents=True)
        outside = self.home / "outside-icons"
        outside.mkdir()
        (share / "icons").symlink_to(outside)
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        self.assertEqual(list(outside.iterdir()), [])
        self.assertTrue((share / "icons").is_symlink())
        self.assertIn("Icon=applications-games\n", self.desktop.read_text())

    def test_off_removes_only_marked_file_and_recorded_icon(self):
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        other = self.apps / "other.desktop"
        other.write_bytes(b"OTHER")
        icon_dir = self.home / ".local/share/icons/hicolor/256x256/apps"
        neighbor = icon_dir / "other.png"
        neighbor.write_bytes(b"NEIGHBOR")
        png = icon_dir / "omaputt.png"
        svg = self.home / ".local/share/icons/hicolor/scalable/apps/omaputt.svg"
        png.write_bytes(b"TAMPERED")
        rc, out, err = self.off()
        self.assertNotEqual(rc, 0)
        self.assertIn("Left an icon in place", err)
        self.assertFalse(self.desktop.exists())
        self.assertEqual(other.read_bytes(), b"OTHER")
        self.assertEqual(png.read_bytes(), b"TAMPERED")
        self.assertFalse(svg.exists())
        self.assertEqual(neighbor.read_bytes(), b"NEIGHBOR")

    def test_off_removes_matching_icon(self):
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        png = self.home / ".local/share/icons/hicolor/256x256/apps/omaputt.png"
        svg = self.home / ".local/share/icons/hicolor/scalable/apps/omaputt.svg"
        rc, out, err = invoke(["state.py", "launcher-remove"], self.home)
        self.assertEqual(rc, 0, err)
        self.assertFalse(self.desktop.exists())
        self.assertFalse(png.exists())
        self.assertFalse(svg.exists())
        self.assertFalse((self.leaf / "launcher.json").exists())

    def test_off_drops_icon_record_when_an_icon_stays(self):
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        png = self.home / ".local/share/icons/hicolor/256x256/apps/omaputt.png"
        png.write_bytes(b"TAMPERED")
        rc, out, err = self.off()
        self.assertNotEqual(rc, 0)
        self.assertIn("Left an icon in place", err)
        self.assertEqual(png.read_bytes(), b"TAMPERED")
        self.assertFalse((self.leaf / "launcher.json").exists())

    def test_off_leaves_untrusted_icon_record(self):
        self.leaf.mkdir()
        record = self.leaf / "launcher.json"
        body = '{"version":1,"icons":"nope"}'
        record.write_text(body)
        os.chmod(record, 0o600)
        rc, out, err = self.off()
        self.assertNotEqual(rc, 0)
        self.assertEqual(record.read_text(), body)

    def _cache_calls(self):
        calls = []

        def fake_run(argv, **kwargs):
            calls.append((list(argv), kwargs))
            return subprocess.CompletedProcess(argv, 0)

        return calls, fake_run

    def test_icon_cache_runs_after_on_and_off(self):
        binary = "/usr/bin/gtk-update-icon-cache"
        if not os.path.isfile(binary):
            self.skipTest("gtk-update-icon-cache is not installed")
        hicolor = self.home / ".local/share/icons/hicolor"
        hicolor.mkdir(parents=True)
        (hicolor / "index.theme").write_text("[Icon Theme]\nName=Hicolor\n")
        calls, fake_run = self._cache_calls()
        old = STATE.subprocess.run
        STATE.subprocess.run = fake_run
        try:
            rc, out, err = self.on()
            self.assertEqual(rc, 0, err)
            rc, out, err = self.off()
            self.assertEqual(rc, 0, err)
        finally:
            STATE.subprocess.run = old
        self.assertEqual(len(calls), 2)
        expect = [binary, "-q", "-t", str(hicolor)]
        for argv, kwargs in calls:
            self.assertEqual(argv, expect)
            self.assertEqual(kwargs.get("timeout"), 2)
            self.assertIsNot(kwargs.get("shell"), True)
            self.assertEqual(kwargs.get("env"), {"PATH": "/usr/bin"})
            self.assertNotIn("sh -c", " ".join(argv))

    def test_icon_cache_skipped_without_index(self):
        calls, fake_run = self._cache_calls()
        old = STATE.subprocess.run
        STATE.subprocess.run = fake_run
        try:
            rc, out, err = self.on()
            self.assertEqual(rc, 0, err)
            rc, out, err = self.off()
            self.assertEqual(rc, 0, err)
        finally:
            STATE.subprocess.run = old
        self.assertEqual(calls, [])

    def test_icon_cache_skips_symlink_index(self):
        hicolor = self.home / ".local/share/icons/hicolor"
        hicolor.mkdir(parents=True)
        target = hicolor / "notes.txt"
        target.write_text("nope")
        (hicolor / "index.theme").symlink_to(target)
        calls, fake_run = self._cache_calls()
        old = STATE.subprocess.run
        STATE.subprocess.run = fake_run
        try:
            rc, out, err = self.on()
            self.assertEqual(rc, 0, err)
        finally:
            STATE.subprocess.run = old
        self.assertEqual(calls, [])
        self.assertEqual(target.read_text(), "nope")

    def test_icon_cache_had_index_and_missing_binary(self):
        calls = []

        def fake_run(argv, **kwargs):
            calls.append(list(argv))

        # had an index, but the directory is gone: do not launch.
        old_run = STATE.subprocess.run
        STATE.subprocess.run = fake_run
        try:
            STATE.refresh_icon_cache(str(self.home), True)
            self.assertEqual(calls, [])
            hicolor = self.home / ".local/share/icons/hicolor"
            hicolor.mkdir(parents=True)
            (hicolor / "index.theme").write_text("index")
            old = STATE._cache_bin_ok
            STATE._cache_bin_ok = lambda path: False
            try:
                STATE.refresh_icon_cache(str(self.home), True)
            finally:
                STATE._cache_bin_ok = old
            self.assertEqual(calls, [])
            icons = self.home / ".local/share/icons"
            moved = self.home / "moved-hicolor"
            hicolor.rename(moved)
            (icons / "hicolor").symlink_to(moved)
            STATE.refresh_icon_cache(str(self.home), True)
            self.assertEqual(calls, [])
            (icons / "hicolor").unlink()
            moved.rename(hicolor)
            if not os.path.isfile("/usr/bin/gtk-update-icon-cache"):
                self.assertEqual(calls, [])
                return
            STATE.refresh_icon_cache(str(self.home), True)
            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][0], "/usr/bin/gtk-update-icon-cache")
            self.assertEqual(calls[0][1:], ["-q", "-t", str(hicolor)])
        finally:
            STATE.subprocess.run = old_run

    def test_icon_cache_failure_does_not_block_toggle(self):
        hicolor = self.home / ".local/share/icons/hicolor"
        hicolor.mkdir(parents=True)
        (hicolor / "index.theme").write_text("index")

        def boom(argv, **kwargs):
            raise subprocess.TimeoutExpired(argv, 2)

        old = STATE.subprocess.run
        STATE.subprocess.run = boom
        try:
            rc, out, err = self.on()
            self.assertEqual(rc, 0, err)
            self.assertTrue(self.desktop.is_file())
            rc, out, err = self.off()
            self.assertEqual(rc, 0, err)
            self.assertFalse(self.desktop.exists())
        finally:
            STATE.subprocess.run = old

    def test_icon_replace_holds_the_old_bytes(self):
        icon_dir = self.home / ".local/share/icons/hicolor/256x256/apps"
        icon_dir.mkdir(parents=True)
        icon = icon_dir / "omaputt.png"
        old = b"OLD-ICON-BYTES"
        icon.write_bytes(old)
        old_sha = hashlib.sha256(old).hexdigest()
        new = b"NEW-ICON-BYTES"
        fd = os.open(icon_dir, os.O_RDONLY | os.O_DIRECTORY)
        try:
            status, hold = STATE.place_one(fd, "omaputt.png", new, "0" * 64)
            self.assertEqual(status, "taken")
            self.assertIsNone(hold)
            self.assertEqual(icon.read_bytes(), old)
            status, hold = STATE.place_one(fd, "omaputt.png", new, old_sha)
            self.assertEqual(status, "replaced")
            self.assertEqual(icon.read_bytes(), new)
            hold_path = icon_dir / hold[0]
            self.assertTrue(hold_path.is_file())
            self.assertEqual(hold_path.read_bytes(), old)
            self.assertTrue(STATE.restore_hold_file(fd, "omaputt.png", hold[0], hold[1], hold[2]))
        finally:
            os.close(fd)
        self.assertEqual(icon.read_bytes(), old)
        self.assertFalse((icon_dir / ".hold-omaputt.png").exists())

    def test_restore_record_leaves_a_changed_file(self):
        self.leaf.mkdir(mode=0o700)
        rows = [{"path": "omaputt.png", "sha256": "ab" * 32}]
        new_raw = STATE._record_bytes(rows)
        old_raw = b'{"icons":[],"version":1}'
        path = self.leaf / "launcher.json"

        def write(data):
            fd = os.open(path, os.O_CREAT | os.O_WRONLY | os.O_TRUNC | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
            try:
                os.fchmod(fd, 0o600)
                os.write(fd, data)
                os.fsync(fd)
            finally:
                os.close(fd)

        write(new_raw)
        dfd = os.open(self.leaf, os.O_RDONLY | os.O_DIRECTORY)
        err_buf = io.StringIO()
        old_err = sys.stderr
        sys.stderr = err_buf
        try:
            STATE.restore_record(dfd, old_raw, rows)
            self.assertEqual(path.read_bytes(), old_raw)
            self.assertEqual(err_buf.getvalue(), "")
            concurrent = b'{"icons":[{"path":"other","sha256":"' + (b"cd" * 32) + b'"}],"version":1}'
            write(concurrent)
            err_buf.seek(0)
            err_buf.truncate(0)
            STATE.restore_record(dfd, old_raw, rows)
            self.assertEqual(path.read_bytes(), concurrent)
            err = err_buf.getvalue()
            self.assertIn("conflict:", err)
            parked = sorted(name for name in os.listdir(self.leaf) if name.startswith(".conflict-launcher-"))
            self.assertEqual(len(parked), 1)
            self.assertEqual((self.leaf / parked[0]).read_bytes(), old_raw)
            self.assertIn(parked[0], err)
            write(new_raw)
            err_buf.seek(0)
            err_buf.truncate(0)
            STATE.restore_record(dfd, None, rows)
            self.assertFalse(path.exists())
            write(concurrent)
            err_buf.seek(0)
            err_buf.truncate(0)
            STATE.restore_record(dfd, None, rows)
            self.assertEqual(path.read_bytes(), concurrent)
        finally:
            sys.stderr = old_err
            os.close(dfd)

    def test_desktop_file_validate(self):
        tool = "/usr/bin/desktop-file-validate"
        if not os.path.isfile(tool) or os.path.islink(tool):
            self.skipTest("desktop-file-validate is not installed")
        rc, out, err = self.on()
        self.assertEqual(rc, 0, err)
        proc = subprocess.run([tool, str(self.desktop)], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)


    def test_scores_v1_and_v2_round_trip(self):
        v1 = b'{"version":1,"best":{"builtin-hyprlinks":{"total":28,"holes":{"h1":2}}}}'
        rc, out, err = invoke(["state.py", "write", "scores"], self.home, v1)
        self.assertEqual(rc, 0, err)
        path = self.leaf / "scores.json"
        self.assertEqual(path.read_bytes(), v1)
        self.assertEqual(mode_of(path), 0o600)
        rc, out, err = invoke(["state.py", "read", "scores"], self.home)
        self.assertEqual(rc, 0, err)
        self.assertEqual(out, v1)
        v2 = b'{"version":2,"best":{"ok-course":{"total":null,"holes":{"h2":4}}}}'
        rc, out, err = invoke(["state.py", "write", "scores"], self.home, v2)
        self.assertEqual(rc, 0, err)
        self.assertEqual(path.read_bytes(), v2)
        self.assertEqual(mode_of(path), 0o600)

    def test_scores_reject_bad_shape_and_other_versions(self):
        path = self.leaf / "scores.json"
        bad = [
            b'{"version":3,"best":{}}',
            b'{"version":true,"best":{}}',
            b'{"version":1}',
            b'{"version":2,"best":[]}',
            b'{"version":2,"best":{"BAD":{"total":1,"holes":{}}}}',
            b'{"version":2,"best":{"ok":{"total":1000,"holes":{}}}}',
            b'{"version":2,"best":{"ok":{"total":1,"holes":{"h":100}}}}',
            b'{"version":2,"best":{"ok":{"total":1,"holes":{"h":true}}}}',
        ]
        holes = ",".join('"h%d":1' % i for i in range(19))
        bad.append(('{"version":2,"best":{"ok":{"total":1,"holes":{%s}}}}' % holes).encode())
        for payload in bad:
            rc, out, err = invoke(["state.py", "write", "scores"], self.home, payload)
            self.assertNotEqual(rc, 0, payload)
            self.assertFalse(path.exists(), payload)
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, b'{"version":2}')
        self.assertNotEqual(rc, 0)
        self.assertFalse((self.leaf / "settings.json").exists())
        rc, out, err = invoke(["state.py", "write", "index"], self.home, b'{"version":2,"courses":{},"exports":{}}')
        self.assertNotEqual(rc, 0)
        self.assertFalse((self.leaf / "index.json").exists())
        rc, out, err = invoke(["state.py", "write", "settings"], self.home, b'{"version":1,"muted":true}')
        self.assertEqual(rc, 0, err)

    def test_copy_argv_and_fail_closed(self):
        self.assertEqual(
            STATE.COPY_ARGV,
            ("/usr/bin/timeout", "-k", "1", "3", "/usr/bin/wl-copy", "--sensitive"),
        )
        real_popen = STATE.subprocess.Popen

        def refuse_spawn(*args, **kwargs):
            raise AssertionError("spawned")

        STATE.subprocess.Popen = refuse_spawn
        try:
            rc, out, err = invoke(["state.py", "copy"], self.home, b"x" * (STATE.MAX_CLIP + 1))
        finally:
            STATE.subprocess.Popen = real_popen
        self.assertEqual(rc, 3)
        self.assertIn("OVERSIZE", err)
        real_isfile = STATE.os.path.isfile

        def hide_copy(path):
            if path == "/usr/bin/wl-copy":
                return False
            return real_isfile(path)

        STATE.os.path.isfile = hide_copy
        STATE.subprocess.Popen = refuse_spawn
        try:
            rc, out, err = invoke(["state.py", "copy"], self.home, b"{}")
        finally:
            STATE.os.path.isfile = real_isfile
            STATE.subprocess.Popen = real_popen
        self.assertEqual(rc, 3)
        self.assertIn("MISSING", err)


if __name__ == "__main__":
    unittest.main()
