#!/usr/bin/python3
"""OmaPutt state helper. Invoked as /usr/bin/python3 -I -S helpers/state.py <op> [name].

Payloads arrive on stdin and leave on stdout. Nothing private is placed on argv.
The state directory is ~/.local/state/omarchy/omaputt, walked from the passwd
home with O_NOFOLLOW. Writes are exclusive temps, fsync, then rename.

launcher-on publishes one desktop file and, when the icon name is free, the
plugin logo. launcher-off and launcher-remove delete only that desktop file
when it carries our marker, and only icon files whose path and digest match
the record.

Replacing or deleting a name that already exists moves that directory entry
aside first. The moved file is identified from its own descriptor. It is
removed or replaced only when it is the file this call expected. Anything
else is linked back without overwriting, or kept under a hidden name.
"""
import errno
import fcntl
import hashlib
import json
import math
import os
import pwd
import re
import select
import signal
import stat
import subprocess
import sys

MAX_COURSE = 240000
MAX_SMALL = 262144
MAX_THEME = 65536
MAX_CLIP = 240000
# Clipboard copy is this argv only. No PATH lookup and no stand-in binary.
COPY_ARGV = ("/usr/bin/timeout", "-k", "1", "3", "/usr/bin/wl-copy", "--sensitive")
SCORE_ID_RE = re.compile(r"[a-z0-9-]{1,40}")
MAX_COURSES = 100
MAX_INBOX = 50
ID_RE = re.compile(r"[a-z0-9]{12}")
INBOX_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.json")
HOLD_RE = re.compile(r"\.hold-[a-z0-9]{12}")
SMALL_NAME = {"settings": "settings.json", "scores": "scores.json", "index": "index.json"}
THEME_KEYS = (
    "background", "foreground", "accent", "muted", "red", "yellow", "green",
    "blue", "cyan", "magenta", "orange", "urgent", "warning",
)
_STOP = False
_CHILD = None


def _on_signal(signum, frame):
    global _STOP
    _STOP = True


signal.signal(signal.SIGTERM, _on_signal)
signal.signal(signal.SIGINT, _on_signal)


def home_dir():
    return pwd.getpwuid(os.geteuid()).pw_dir


def _component(name):
    # One leading dot is allowed so ".local" can be walked. "." and ".." cannot.
    if not name or name in (".", ".."):
        return False
    return re.fullmatch(r"\.?[A-Za-z0-9][A-Za-z0-9._-]{0,63}", name) is not None


def open_dir_chain(root, parts, private_from=None):
    """Walk `parts` under `root` with held descriptors. Refuse a symlink.
    Directories at index >= private_from are created 0700 and, when we own
    them, tightened to 0700. Earlier components are only opened.
    """
    if not parts or not all(_component(p) for p in parts):
        raise PermissionError("refusing directory chain")
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        for i, name in enumerate(parts):
            private = private_from is not None and i >= private_from
            try:
                nfd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd)
            except FileNotFoundError:
                if not private:
                    raise
                os.mkdir(name, 0o700, dir_fd=fd)
                nfd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd)
            os.close(fd)
            fd = nfd
            st = os.fstat(fd)
            if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.geteuid():
                raise PermissionError("untrusted directory")
            if private and (st.st_mode & 0o077):
                os.fchmod(fd, 0o700)
        return fd
    except BaseException:
        os.close(fd)
        raise


def plugin_dir(root=None):
    base = root or home_dir()
    # .local/state/omarchy are shared; omaputt is ours.
    return open_dir_chain(base, [".local", "state", "omarchy", "omaputt"], private_from=3)


def subdir(parent, name):
    if not _component(name):
        raise PermissionError("refusing directory")
    try:
        fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=parent)
    except FileNotFoundError:
        os.mkdir(name, 0o700, dir_fd=parent)
        fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=parent)
    st = os.fstat(fd)
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.geteuid():
        os.close(fd)
        raise PermissionError("untrusted directory")
    if st.st_mode & 0o077:
        os.fchmod(fd, 0o700)
    return fd


def _lock_matches(st, st_path):
    mode = stat.S_IMODE(st.st_mode)
    return (stat.S_ISREG(st.st_mode) and st.st_uid == os.geteuid() and st.st_nlink == 1
            and mode == 0o600 and st.st_ino == st_path.st_ino and st.st_dev == st_path.st_dev)


def open_lock(dirfd):
    """flock a 0600 regular lock we own. Never chmod or unlink the lock inode."""
    name = ".lock"
    fd = None
    try:
        fd = os.open(name, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=dirfd)
    except FileExistsError:
        fd = None
    if fd is None:
        try:
            st_path = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
        except OSError as exc:
            raise PermissionError("lock refused") from exc
        try:
            # O_NONBLOCK so a FIFO swapped in for the lock cannot stall flock.
            fd = os.open(name, os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=dirfd)
        except OSError as exc:
            raise PermissionError("lock refused") from exc
    else:
        try:
            st_path = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
        except OSError as exc:
            os.close(fd)
            raise PermissionError("lock refused") from exc
    st = os.fstat(fd)
    if not _lock_matches(st, st_path):
        os.close(fd)
        raise PermissionError("lock refused")
    fcntl.flock(fd, fcntl.LOCK_EX)
    return fd


def _safe_name(name):
    return bool(_component(name) or INBOX_RE.fullmatch(name or "") or HOLD_RE.fullmatch(name or ""))


def read_file(dirfd, name, limit, strict_mode=True):
    got = _read_opened(dirfd, name, limit, strict_mode=strict_mode, allow_nlink=False, bind_inode=False)
    if got is None:
        return None
    return got[0]


def read_identity(dirfd, name, limit, strict_mode=True, allow_nlink=False):
    """(data, st_dev, st_ino, st_nlink) from one O_NOFOLLOW open, or None if missing.

    The path lstat and the fd fstat must name the same file.
    """
    return _read_opened(dirfd, name, limit, strict_mode=strict_mode, allow_nlink=allow_nlink, bind_inode=True)


def _read_opened(dirfd, name, limit, strict_mode, allow_nlink, bind_inode):
    if not _safe_name(name):
        raise PermissionError("refusing name")
    st_path = None
    if bind_inode:
        try:
            st_path = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
        except FileNotFoundError:
            return None
        except OSError as exc:
            raise PermissionError("refusing file") from exc
        if stat.S_ISLNK(st_path.st_mode) or not stat.S_ISREG(st_path.st_mode):
            raise PermissionError("refusing file")
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=dirfd)
    except FileNotFoundError:
        return None
    except OSError as exc:
        raise PermissionError("refusing file") from exc
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid() or st.st_size > limit:
            raise PermissionError("refusing file")
        if bind_inode and (st.st_dev != st_path.st_dev or st.st_ino != st_path.st_ino):
            raise PermissionError("refusing file")
        if strict_mode and (st.st_mode & 0o077):
            raise PermissionError("refusing file")
        if strict_mode and not allow_nlink and st.st_nlink != 1:
            raise PermissionError("refusing file")
        before = st.st_size
        os.set_blocking(fd, True)
        data = b""
        while len(data) <= limit:
            if _STOP:
                raise PermissionError("cancelled")
            chunk = os.read(fd, min(65536, limit + 1 - len(data)))
            if not chunk:
                break
            data += chunk
        if len(data) > limit:
            raise PermissionError("too large")
        st2 = os.fstat(fd)
        if st2.st_size != before or not stat.S_ISREG(st2.st_mode):
            raise PermissionError("refusing file")
        if bind_inode and (st2.st_dev != st.st_dev or st2.st_ino != st.st_ino):
            raise PermissionError("refusing file")
        return data, st2.st_dev, st2.st_ino, st2.st_nlink
    finally:
        os.close(fd)


def _write_temp(dirfd, data):
    tmp = ".tmp." + os.urandom(8).hex()
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=dirfd)
    try:
        os.fchmod(fd, 0o600)
        view = memoryview(data)
        while view:
            n = os.write(fd, view)
            if n <= 0:
                raise OSError("short write")
            view = view[n:]
        os.fsync(fd)
        return tmp, fd
    except BaseException:
        os.close(fd)
        try:
            os.unlink(tmp, dir_fd=dirfd)
        except OSError:
            pass
        raise


def publish_new(dirfd, name, data):
    """No-clobber publish. link(2) fails if the name exists."""
    tmp, fd = _write_temp(dirfd, data)
    try:
        os.link(tmp, name, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
        os.fsync(dirfd)
    except BaseException:
        try:
            os.unlink(tmp, dir_fd=dirfd)
        except OSError:
            pass
        os.close(fd)
        raise
    os.unlink(tmp, dir_fd=dirfd)
    os.close(fd)
    os.fsync(dirfd)


def _write_temp_mode(dirfd, data, mode):
    tmp = ".tmp." + os.urandom(8).hex()
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, mode, dir_fd=dirfd)
    try:
        os.fchmod(fd, mode)
        view = memoryview(data)
        while view:
            n = os.write(fd, view)
            if n <= 0:
                raise OSError("short write")
            view = view[n:]
        os.fsync(fd)
        return tmp, fd
    except BaseException:
        os.close(fd)
        try:
            os.unlink(tmp, dir_fd=dirfd)
        except OSError:
            pass
        raise


def publish_mode_new(dirfd, name, data, mode):
    """No-clobber publish. link(2) fails if the name exists, including a symlink."""
    tmp, fd = _write_temp_mode(dirfd, data, mode)
    try:
        os.link(tmp, name, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
        os.fsync(dirfd)
    except BaseException:
        try:
            os.unlink(tmp, dir_fd=dirfd)
        except OSError:
            pass
        os.close(fd)
        raise
    os.unlink(tmp, dir_fd=dirfd)
    os.close(fd)
    os.fsync(dirfd)


def publish_replace(dirfd, name, data):
    # The one allowed rename over a live name. settings.json, scores.json, and
    # index.json are plugin-owned whole-file state, replaced by an explicit
    # user save. There is nothing to verify first. Renaming an O_EXCL temp
    # onto the name is atomic, so readers and a crash always see the old file
    # or the new one, never a missing file. rename does not follow a symlink
    # at `name`. A directory at `name` fails and is left in place.
    tmp, fd = _write_temp(dirfd, data)
    try:
        os.rename(tmp, name, src_dir_fd=dirfd, dst_dir_fd=dirfd)
        os.fsync(dirfd)
    except BaseException:
        try:
            os.unlink(tmp, dir_fd=dirfd)
        except OSError:
            pass
        os.close(fd)
        raise
    os.close(fd)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


_OPEN_EXISTING = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC


def _single_component(name):
    if not name or name in (".", ".."):
        return False
    if "/" in name or "\\" in name or "\x00" in name:
        return False
    return True


def _fsync_dir(dirfd):
    try:
        os.fsync(dirfd)
    except OSError:
        pass


def take_away(dirfd, name):
    """Move `name` to a private `.take-<16 hex>` in the same directory.

    Returns ("gone", None) when the name is already absent, or ("taken",
    take_name). The rename destination is a fresh random name, so the call
    does not replace some other file. Whatever directory entry was at `name`
    is now only at the returned name. Nothing is deleted.
    """
    if not _single_component(name):
        raise PermissionError("refusing name")
    for _attempt in range(8):
        take = ".take-" + os.urandom(8).hex()
        try:
            os.stat(take, dir_fd=dirfd, follow_symlinks=False)
        except FileNotFoundError:
            pass
        else:
            continue
        try:
            os.rename(name, take, src_dir_fd=dirfd, dst_dir_fd=dirfd)
        except FileNotFoundError:
            return "gone", None
        except FileExistsError:
            continue
        return "taken", take
    raise OSError("could not move the name aside")


def identify_taken(dirfd, name, limit):
    """Read `name` from one non-following, non-blocking open.

    Returns (data, dev, ino, nlink, digest) for a regular file owned by this
    user within `limit`. A symlink, FIFO, directory, device, or oversize file
    returns None. The open cannot block when the name has become a FIFO.
    """
    if not _single_component(name):
        return None
    try:
        fd = os.open(name, _OPEN_EXISTING, dir_fd=dirfd)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid() or st.st_size > limit:
            return None
        before = st.st_size
        os.set_blocking(fd, True)
        data = b""
        while len(data) <= limit:
            if _STOP:
                return None
            chunk = os.read(fd, min(65536, limit + 1 - len(data)))
            if not chunk:
                break
            data += chunk
        if len(data) > limit:
            return None
        st2 = os.fstat(fd)
        if (not stat.S_ISREG(st2.st_mode) or st2.st_size != before
                or st2.st_ino != st.st_ino or st2.st_dev != st.st_dev):
            return None
        return data, st2.st_dev, st2.st_ino, st2.st_nlink, sha256(data)
    finally:
        os.close(fd)


def _expect_match(info, expect):
    if info is None or not expect or len(expect) != 3:
        return False
    _data, dev, ino, _nlink, digest = info
    return dev == expect[0] and ino == expect[1] and digest == expect[2]


def _rename_aside(dirfd, src, prefix):
    """Rename a private name to another new hidden name. Never touches a live course name."""
    if not prefix.startswith("."):
        prefix = "." + prefix
    for _attempt in range(8):
        dest = prefix + os.urandom(8).hex()
        if len(dest) > 80:
            dest = ".conflict-" + os.urandom(8).hex()
        try:
            os.stat(dest, dir_fd=dirfd, follow_symlinks=False)
        except FileNotFoundError:
            pass
        else:
            continue
        try:
            os.rename(src, dest, src_dir_fd=dirfd, dst_dir_fd=dirfd)
        except FileNotFoundError:
            return None
        except OSError:
            continue
        return dest
    return None


def put_back(dirfd, take, name, conflict_prefix=".conflict-"):
    """Link `take` back onto `name` without clobbering, then drop `take`.

    Returns ("live", None) when `name` has that entry again. When `name` is
    already taken, or the entry cannot be linked, returns ("conflict", parked)
    and leaves the displaced bytes under a hidden name. `name` is not overwritten.
    """
    try:
        os.link(take, name, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
    except OSError:
        parked = _rename_aside(dirfd, take, conflict_prefix)
        return "conflict", parked
    try:
        os.unlink(take, dir_fd=dirfd)
    except OSError:
        pass
    _fsync_dir(dirfd)
    return "live", None


def delete_matching(dirfd, name, expect, limit, conflict_prefix=".conflict-"):
    """Unlink `name` only when the file moved aside is `expect` (dev, ino, sha256).

    Returns ("deleted", None), ("gone", None), or ("rejected", parked).
    A different file is put back, or kept hidden when the live name was taken again.
    """
    if not expect or len(expect) != 3:
        return "rejected", None
    status, take = take_away(dirfd, name)
    if status != "taken":
        return "gone", None
    info = identify_taken(dirfd, take, limit)
    if not _expect_match(info, expect):
        _where, parked = put_back(dirfd, take, name, conflict_prefix)
        return "rejected", parked
    try:
        os.unlink(take, dir_fd=dirfd)
    except OSError:
        put_back(dirfd, take, name, conflict_prefix)
        return "rejected", None
    _fsync_dir(dirfd)
    return "deleted", None


def replace_matching(dirfd, name, data, mode, expect, limit, conflict_prefix=".conflict-"):
    """Install `data` at `name` only when the file moved aside is `expect`.

    Returns ("replaced", None), ("gone", None), or ("rejected", parked).
    On rejection the displaced file is back at `name`, or both it and a newer
    file are kept. The new bytes are not written over a file that failed the check.
    """
    status, take = take_away(dirfd, name)
    if status != "taken":
        return "gone", None
    info = identify_taken(dirfd, take, limit)
    if not _expect_match(info, expect):
        _where, parked = put_back(dirfd, take, name, conflict_prefix)
        return "rejected", parked
    fd = None
    tmp = None
    linked = False
    try:
        try:
            tmp, fd = _write_temp_mode(dirfd, data, mode)
            os.link(tmp, name, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
            linked = True
        except OSError:
            _where, parked = put_back(dirfd, take, name, conflict_prefix)
            return "rejected", parked
        try:
            os.unlink(take, dir_fd=dirfd)
        except OSError:
            pass
        _fsync_dir(dirfd)
        return "replaced", None
    finally:
        if fd is not None:
            os.close(fd)
        if tmp is not None and not linked:
            try:
                os.unlink(tmp, dir_fd=dirfd)
            except OSError:
                pass
        elif tmp is not None:
            try:
                os.unlink(tmp, dir_fd=dirfd)
            except OSError:
                pass


def _read_stdin(limit):
    data = sys.stdin.buffer.read(limit + 1)
    if data is None:
        data = b""
    if len(data) > limit:
        raise ValueError("too large")
    return data


def _load_index(dirfd):
    raw = read_file(dirfd, "index.json", MAX_SMALL, strict_mode=True)
    if not raw:
        return {"version": 1, "courses": {}, "exports": {}}
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError):
        return None
    if not isinstance(doc, dict) or doc.get("version") != 1:
        return None
    courses = doc.get("courses") if isinstance(doc.get("courses"), dict) else {}
    exports = doc.get("exports") if isinstance(doc.get("exports"), dict) else {}
    return {"version": 1, "courses": courses, "exports": exports}


def _write_index(dirfd, index):
    data = json.dumps(index, separators=(",", ":"), sort_keys=True).encode("utf-8")
    publish_replace(dirfd, "index.json", data)


def _digest_ok(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def op_read_small(root, which):
    name = SMALL_NAME.get(which)
    if not name:
        return 2
    dfd = plugin_dir(root)
    try:
        raw = read_file(dfd, name, MAX_SMALL, strict_mode=True)
    finally:
        os.close(dfd)
    if raw:
        sys.stdout.buffer.write(raw)
    return 0


def _finite_in(value, limit):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if not math.isfinite(value):
        return False
    return 0 <= value < limit


def _scores_doc_ok(doc):
    """Version 1 and 2 share one best map. Reject anything outside the clamps."""
    best = doc.get("best")
    if not isinstance(best, dict) or len(best) > 200:
        return False
    for cid, row in best.items():
        if not isinstance(cid, str) or SCORE_ID_RE.fullmatch(cid) is None:
            return False
        if not isinstance(row, dict):
            return False
        total = row.get("total", None)
        if total is not None and not _finite_in(total, 1000):
            return False
        holes = row.get("holes", {})
        if holes is None:
            holes = {}
        if not isinstance(holes, dict) or len(holes) > 18:
            return False
        for hk, strokes in holes.items():
            if not isinstance(hk, str) or len(hk) > 40:
                return False
            if not _finite_in(strokes, 100):
                return False
    return True


def _small_version_ok(which, doc):
    if not isinstance(doc, dict):
        return False
    version = doc.get("version")
    # bool is a subclass of int. True must not pass as version 1.
    if isinstance(version, bool) or not isinstance(version, int):
        return False
    if which == "scores":
        return version in (1, 2) and _scores_doc_ok(doc)
    return version == 1


def op_write_small(root, which):
    name = SMALL_NAME.get(which)
    if not name:
        return 2
    data = _read_stdin(MAX_SMALL)
    try:
        doc = json.loads(data.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError):
        return 3
    if not _small_version_ok(which, doc):
        return 3
    dfd = plugin_dir(root)
    lock = open_lock(dfd)
    try:
        publish_replace(dfd, name, data)
    finally:
        os.close(lock)
        os.close(dfd)
    return 0


def op_read_course(root, cid):
    if not ID_RE.fullmatch(cid or ""):
        return 2
    dfd = plugin_dir(root)
    try:
        cdfd = subdir(dfd, "courses")
        try:
            raw = read_file(cdfd, cid + ".json", MAX_COURSE, strict_mode=True)
        finally:
            os.close(cdfd)
    finally:
        os.close(dfd)
    if raw:
        sys.stdout.buffer.write(raw)
    return 0


def _classify_live(dirfd, name, data, limit):
    """('match', (dev, ino, digest)) when `name` is exactly `data`.

    'gone' if the name is absent. 'other' if it is present but not that file.
    """
    try:
        got = read_identity(dirfd, name, limit, strict_mode=True, allow_nlink=False)
    except PermissionError:
        return "other", None
    if got is None:
        return "gone", None
    body, dev, ino, _nlink = got
    if body != data:
        return "other", None
    return "match", (dev, ino, sha256(data))


def _live_snapshot(dirfd, name, limit):
    """(body, dev, ino, nlink), 'gone', or 'refused'. Allows nlink > 1."""
    try:
        got = read_identity(dirfd, name, limit, strict_mode=True, allow_nlink=True)
    except PermissionError:
        return "refused"
    if got is None:
        return "gone"
    return got


def _matches_published(got, ident):
    body, dev, ino, _nlink = got
    return dev == ident[0] and ino == ident[1] and sha256(body) == ident[2]


def _hold_proof(dirfd, hold, old_digest):
    """(dev, ino) when `hold` is still the recorded previous bytes."""
    got = _live_snapshot(dirfd, hold, MAX_COURSE)
    if got == "gone" or got == "refused":
        return None
    body, dev, ino, _nlink = got
    if sha256(body) != old_digest:
        return None
    return dev, ino


def _unlink_if_published(dirfd, name, ident, limit):
    """Unlink `name` only while the moved-aside file is still `ident`. True if gone or removed."""
    if not ident:
        return False
    kind, _parked = delete_matching(dirfd, name, ident, limit, ".conflict-")
    return kind in ("deleted", "gone")


def _drop_hold_name(dirfd, hold, dev, ino, old_digest):
    """Unlink the extra hold name when another link still has those bytes."""
    status, take = take_away(dirfd, hold)
    if status != "taken":
        return
    info = identify_taken(dirfd, take, MAX_COURSE)
    expect = (dev, ino, old_digest)
    if info is None or not _expect_match(info, expect) or info[3] < 2:
        put_back(dirfd, take, hold, ".conflict-")
        return
    try:
        os.unlink(take, dir_fd=dirfd)
    except OSError:
        put_back(dirfd, take, hold, ".conflict-")
        return
    _fsync_dir(dirfd)


def _park_hold(cdfd, hold, cid, old_digest):
    """Move the hold to a hidden `.conflict-<id>-` name. Return that name, or None.

    The hold is moved aside and checked. A different file is put back on the
    hold name and is not deleted. The previous bytes stay under the conflict name.
    """
    proved = _hold_proof(cdfd, hold, old_digest)
    if proved is None:
        return None
    dev, ino = proved
    status, take = take_away(cdfd, hold)
    if status != "taken":
        return None
    info = identify_taken(cdfd, take, MAX_COURSE)
    if not _expect_match(info, (dev, ino, old_digest)):
        put_back(cdfd, take, hold, ".conflict-" + cid + "-")
        return None
    return _rename_aside(cdfd, take, ".conflict-" + cid + "-")


def _say_course_conflict(kept):
    _say("conflict: the course changed while saving; the previous version is kept as %s in the courses folder" % kept)


def _say_course_left():
    _say("conflict: the course changed while saving; left the course file in place")


def op_write_course(root, cid):
    if not ID_RE.fullmatch(cid or ""):
        return 2
    data = _read_stdin(MAX_COURSE)
    try:
        doc = json.loads(data.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError):
        return 3
    if not isinstance(doc, dict) or doc.get("version") != 1:
        return 3
    digest = sha256(data)
    name = cid + ".json"
    dfd = plugin_dir(root)
    lock = open_lock(dfd)
    hold = None
    cdfd = None
    try:
        index = _load_index(dfd)
        if index is None:
            sys.stderr.write("index unreadable\n")
            return 3
        cdfd = subdir(dfd, "courses")
        try:
            got = read_identity(cdfd, name, MAX_COURSE, strict_mode=True)
        except PermissionError:
            return 3
        current = None if got is None else got[0]
        expect = None if got is None else (got[1], got[2], sha256(got[0]))
        recorded = index["courses"].get(cid)
        if current is None:
            if len(index["courses"]) >= MAX_COURSES:
                return 3
            publish_new(cdfd, name, data)
            kind, published = _classify_live(cdfd, name, data, MAX_COURSE)
            if kind != "match":
                if kind == "other":
                    _say_course_left()
                return 3
            index["courses"][cid] = digest
            try:
                _write_index(dfd, index)
            except Exception:
                if not _unlink_if_published(cdfd, name, published, MAX_COURSE):
                    _say_course_left()
                return 3
            return 0
        if not _digest_ok(recorded) or sha256(current) != recorded:
            # No proof this is our file, or it changed. Keep it.
            sys.stderr.write("kept existing course\n")
            return 3
        hold = ".hold-" + cid
        try:
            os.stat(hold, dir_fd=cdfd, follow_symlinks=False)
            sys.stderr.write("hold in the way\n")
            return 3
        except FileNotFoundError:
            pass
        # Move the live course aside and keep it only when it is still the
        # file we just identified. A newer file is put back and not replaced.
        prefix = ".conflict-" + cid + "-"
        status, take = take_away(cdfd, name)
        if status != "taken":
            sys.stderr.write("kept existing course\n")
            return 3
        info = identify_taken(cdfd, take, MAX_COURSE)
        if not _expect_match(info, expect):
            put_back(cdfd, take, name, prefix)
            sys.stderr.write("kept existing course\n")
            return 3
        try:
            os.link(take, hold, src_dir_fd=cdfd, dst_dir_fd=cdfd, follow_symlinks=False)
        except OSError:
            put_back(cdfd, take, name, prefix)
            sys.stderr.write("hold in the way\n")
            return 3
        try:
            os.unlink(take, dir_fd=cdfd)
        except OSError:
            pass
        published = None
        try:
            publish_new(cdfd, name, data)
            kind, published = _classify_live(cdfd, name, data, MAX_COURSE)
            if kind != "match":
                published = None
                raise OSError("readback mismatch")
            index["courses"][cid] = digest
            _write_index(dfd, index)
        except Exception:
            _restore_hold(cdfd, name, hold, recorded, published, cid)
            return 3
        delete_matching(cdfd, hold, expect, MAX_COURSE, prefix)
        return 0
    finally:
        if cdfd is not None:
            os.close(cdfd)
        os.close(lock)
        os.close(dfd)


def _link_hold_or_conflict(cdfd, name, hold, old_digest, hold_dev, hold_ino, cid):
    """No-clobber link of the hold onto `name`. Park the hold if the name is taken."""
    try:
        os.link(hold, name, src_dir_fd=cdfd, dst_dir_fd=cdfd, follow_symlinks=False)
    except OSError:
        kept = _park_hold(cdfd, hold, cid, old_digest)
        if kept:
            _say_course_conflict(kept)
        return False
    _drop_hold_name(cdfd, hold, hold_dev, hold_ino, old_digest)
    return True


def _restore_hold(cdfd, name, hold, old_digest, published, cid):
    """Put the held course back only when `name` is gone or is still the file
    this attempt published. The live name is moved aside first. A different
    file is linked back without overwriting, and the previous bytes stay as
    a hidden `.conflict-` file.
    """
    proved = _hold_proof(cdfd, hold, old_digest)
    if proved is None:
        return
    hold_dev, hold_ino = proved
    prefix = ".conflict-" + cid + "-"
    status, take = take_away(cdfd, name)
    if status != "taken":
        _link_hold_or_conflict(cdfd, name, hold, old_digest, hold_dev, hold_ino, cid)
        return
    info = identify_taken(cdfd, take, MAX_COURSE)
    if _expect_match(info, (hold_dev, hold_ino, old_digest)):
        where, parked = put_back(cdfd, take, name, prefix)
        if where == "live":
            _drop_hold_name(cdfd, hold, hold_dev, hold_ino, old_digest)
            return
        kept = _park_hold(cdfd, hold, cid, old_digest)
        _say_course_conflict(kept or parked or hold)
        return
    published_match = published and _expect_match(info, published)
    if published_match:
        try:
            os.link(hold, name, src_dir_fd=cdfd, dst_dir_fd=cdfd, follow_symlinks=False)
        except FileExistsError:
            parked_take = _rename_aside(cdfd, take, prefix)
            kept = _park_hold(cdfd, hold, cid, old_digest)
            _say_course_conflict(kept or parked_take or hold)
            return
        except OSError:
            where, parked_take = put_back(cdfd, take, name, prefix)
            kept = _park_hold(cdfd, hold, cid, old_digest)
            _say_course_conflict(kept or parked_take or hold)
            return
        try:
            os.unlink(take, dir_fd=cdfd)
        except OSError:
            pass
        _fsync_dir(cdfd)
        _drop_hold_name(cdfd, hold, hold_dev, hold_ino, old_digest)
        return
    where, parked_take = put_back(cdfd, take, name, prefix)
    kept = _park_hold(cdfd, hold, cid, old_digest)
    if where == "conflict":
        _say_course_conflict(kept or parked_take or hold)
    else:
        _say_course_conflict(kept or hold)


def op_delete_course(root, cid):
    if not ID_RE.fullmatch(cid or ""):
        return 2
    name = cid + ".json"
    dfd = plugin_dir(root)
    lock = open_lock(dfd)
    try:
        index = _load_index(dfd)
        if index is None:
            return 3
        recorded = index["courses"].get(cid)
        if not _digest_ok(recorded):
            sys.stderr.write("kept course without a checksum\n")
            return 3
        cdfd = subdir(dfd, "courses")
        try:
            try:
                got = read_identity(cdfd, name, MAX_COURSE, strict_mode=True)
            except PermissionError:
                sys.stderr.write("kept course that does not match\n")
                return 3
            if got is None:
                index["courses"].pop(cid, None)
                _write_index(dfd, index)
                return 0
            body, dev, ino, _nlink = got
            if sha256(body) != recorded:
                sys.stderr.write("kept course that does not match\n")
                return 3
            kind, _parked = delete_matching(
                cdfd, name, (dev, ino, recorded), MAX_COURSE, ".conflict-" + cid + "-"
            )
            if kind not in ("deleted", "gone"):
                sys.stderr.write("kept course that does not match\n")
                return 3
        finally:
            os.close(cdfd)
        index["courses"].pop(cid, None)
        _write_index(dfd, index)
        return 0
    finally:
        os.close(lock)
        os.close(dfd)


def _listed_name(name):
    """Hidden rollback names are not courses, inbox files, or exports.

    `.take-*`, `.hold-*`, `.conflict-*`, `.restore.*`, and `.tmp.*` all start
    with a dot. A crash may leave them. Listings never return them, and a
    later save does not need the name to be free.
    """
    return bool(name) and name[0] != "."


def _list_json(dirfd, pattern, limit, suffix_ok):
    names = []
    try:
        entries = os.listdir(dirfd)
    except OSError:
        return None
    entries.sort()
    for name in entries:
        if not _listed_name(name):
            continue
        if not suffix_ok(name):
            continue
        try:
            st = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
        except OSError:
            return None
        if not stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode):
            continue
        if st.st_uid != os.geteuid():
            continue
        names.append({"name": name, "bytes": int(st.st_size)})
        if len(names) >= limit:
            break
    return names


def op_list_courses(root):
    dfd = plugin_dir(root)
    try:
        try:
            cdfd = subdir(dfd, "courses")
        except PermissionError:
            sys.stdout.write("[]")
            return 0
        try:
            rows = _list_json(cdfd, ID_RE, MAX_COURSES, lambda n: ID_RE.fullmatch(n[:-5] if n.endswith(".json") else "") is not None)
        finally:
            os.close(cdfd)
    finally:
        os.close(dfd)
    if rows is None:
        return 3
    sys.stdout.write(json.dumps(rows))
    return 0


def op_list_inbox(root):
    dfd = plugin_dir(root)
    try:
        try:
            ifd = subdir(dfd, "inbox")
        except PermissionError:
            sys.stdout.write("[]")
            return 0
        try:
            rows = _list_json(ifd, INBOX_RE, MAX_INBOX, lambda n: INBOX_RE.fullmatch(n) is not None)
        finally:
            os.close(ifd)
    finally:
        os.close(dfd)
    if rows is None:
        return 3
    sys.stdout.write(json.dumps(rows))
    return 0


def op_read_inbox(root, name):
    if not INBOX_RE.fullmatch(name or ""):
        return 2
    dfd = plugin_dir(root)
    try:
        ifd = subdir(dfd, "inbox")
        try:
            raw = read_file(ifd, name, MAX_COURSE, strict_mode=False)
        finally:
            os.close(ifd)
    finally:
        os.close(dfd)
    if raw:
        sys.stdout.buffer.write(raw)
    return 0


def op_write_export(root, cid):
    if not ID_RE.fullmatch(cid or ""):
        return 2
    data = _read_stdin(MAX_COURSE)
    digest = sha256(data)
    name = cid + ".json"
    dfd = plugin_dir(root)
    lock = open_lock(dfd)
    try:
        index = _load_index(dfd)
        if index is None:
            return 3
        xfd = subdir(dfd, "export")
        try:
            try:
                got = read_identity(xfd, name, MAX_COURSE, strict_mode=True)
            except PermissionError:
                return 3
            recorded = index["exports"].get(cid)
            if got is None:
                publish_new(xfd, name, data)
            elif _digest_ok(recorded) and sha256(got[0]) == recorded:
                kind, _parked = replace_matching(
                    xfd, name, data, 0o600,
                    (got[1], got[2], recorded), MAX_COURSE, ".conflict-" + cid + "-",
                )
                if kind == "gone":
                    publish_new(xfd, name, data)
                elif kind != "replaced":
                    sys.stderr.write("kept existing export\n")
                    return 3
            else:
                sys.stderr.write("kept existing export\n")
                return 3
            checked = read_file(xfd, name, MAX_COURSE, strict_mode=True)
            if checked != data:
                return 3
            index["exports"][cid] = digest
            _write_index(dfd, index)
        finally:
            os.close(xfd)
    finally:
        os.close(lock)
        os.close(dfd)
    sys.stdout.write(name)
    return 0


def op_read_theme(root=None):
    base = root or home_dir()
    parts = [".local", "state", "omarchy", "current", "theme"]
    try:
        fd = open_dir_chain(base, parts, private_from=None)
    except (PermissionError, FileNotFoundError, OSError):
        sys.stdout.write("{}")
        return 0
    try:
        try:
            raw = read_file(fd, "colors.toml", MAX_THEME, strict_mode=False)
        except (PermissionError, OSError):
            sys.stdout.write("{}")
            return 0
    finally:
        os.close(fd)
    colors = {}
    if raw:
        try:
            text = raw.decode("utf-8")
        except UnicodeError:
            text = ""
        for line in text.splitlines():
            if len(colors) >= len(THEME_KEYS):
                break
            m = re.fullmatch(r"\s*([a-z]+)\s*=\s*\"(#[0-9A-Fa-f]{6})\"\s*", line)
            if not m:
                continue
            key, value = m.group(1), m.group(2)
            if key in THEME_KEYS and key not in colors:
                colors[key] = value.lower()
    sys.stdout.write(json.dumps(colors, sort_keys=True))
    return 0


def supervise(argv, cap, seconds, grace="1"):
    """Run argv under /usr/bin/timeout -k. Read at most cap+1 stdout bytes.
    timeout puts the command in its own process group and signals that group.
    """
    global _CHILD
    if _STOP:
        return 130, b""
    # GNU timeout 9.12 treats a "--" after the duration as the command name.
    # Every argv[0] here is an absolute path, so no end-of-options marker is required.
    cmd = ["/usr/bin/timeout", "-k", str(grace), str(seconds)] + list(argv)
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
    )
    _CHILD = proc
    out = b""
    err = b""
    pipes = [proc.stdout, proc.stderr]
    try:
        while pipes:
            if _STOP:
                proc.terminate()
                return 130, b""
            ready, _, _ = select.select(pipes, [], [], 0.2)
            if not ready:
                if proc.poll() is not None:
                    break
                continue
            for pipe in ready:
                chunk = os.read(pipe.fileno(), 65536)
                if not chunk:
                    pipes.remove(pipe)
                    continue
                if pipe is proc.stdout:
                    if len(out) <= cap:
                        out += chunk
                    if len(out) > cap:
                        proc.terminate()
                        return 3, out[: cap + 1]
                else:
                    if len(err) < 4096:
                        err += chunk
        rc = proc.wait(timeout=2)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait(timeout=2)
        _CHILD = None
        proc.stdout.close()
        proc.stderr.close()
    return rc, out


def _timed_out(rc):
    # GNU timeout exits 124. On this coreutils, -k can SIGKILL timeout itself
    # when the child ignores SIGTERM (shell status 137, Python wait status -9).
    return rc in (124, 137) or rc < 0


def op_paste():
    wl_paste = "/usr/bin/wl-paste"
    rc, listing = supervise([wl_paste, "-l"], 8192, 2, "1")
    if rc != 0 or len(listing) > 8192:
        sys.stderr.write("TIMEOUT\n" if _timed_out(rc) else "REFUSED\n")
        return 3
    if b"x-kde-passwordManagerHint" in listing:
        sys.stderr.write("REFUSED\n")
        return 3
    if b"text/plain" not in listing and listing.strip() not in (b"",):
        # Still try text/plain; a missing offer is an empty clipboard.
        if b"text" not in listing:
            sys.stderr.write("EMPTY\n")
            return 3
    rc, data = supervise([wl_paste, "-t", "text/plain"], MAX_CLIP, 3, "1")
    if _timed_out(rc):
        sys.stderr.write("TIMEOUT\n")
        return 3
    if len(data) > MAX_CLIP:
        sys.stderr.write("OVERSIZE\n")
        return 3
    if rc != 0:
        sys.stderr.write("REFUSED\n")
        return 3
    try:
        data.decode("utf-8")
    except UnicodeError:
        sys.stderr.write("REFUSED\n")
        return 3
    sys.stdout.buffer.write(data)
    return 0


def _regular_or_link(path):
    if path != "/usr/bin/timeout" and path != "/usr/bin/wl-copy":
        return False
    try:
        st = os.lstat(path)
    except OSError:
        return False
    if not (stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode)):
        return False
    return os.path.isfile(path)


def _drain_stderr(proc):
    if not proc.stderr:
        return
    try:
        os.read(proc.stderr.fileno(), 4096)
    except (BlockingIOError, OSError):
        return


def op_copy():
    """Copy stdin to the clipboard. Fixed argv, own process group, hard stop."""
    data = _read_stdin(MAX_CLIP)
    global _CHILD
    if _STOP:
        return 130
    if not _regular_or_link("/usr/bin/timeout") or not _regular_or_link("/usr/bin/wl-copy"):
        sys.stderr.write("MISSING\n")
        return 3
    proc = subprocess.Popen(
        list(COPY_ARGV),
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    _CHILD = proc
    rc = 3
    try:
        os.set_blocking(proc.stdin.fileno(), False)
        os.set_blocking(proc.stderr.fileno(), False)
        view = memoryview(data)
        sent = 0
        polls = 0
        while proc.poll() is None:
            if _STOP:
                proc.terminate()
                sys.stderr.write("REFUSED\n")
                return 3
            if polls >= 100:
                proc.kill()
                sys.stderr.write("TIMEOUT\n")
                return 3
            if sent >= len(view) and proc.stdin and not proc.stdin.closed:
                try:
                    proc.stdin.close()
                except OSError:
                    pass
            writable = []
            if sent < len(view) and proc.stdin and not proc.stdin.closed:
                _, writable, _ = select.select([], [proc.stdin], [], 0.05)
            else:
                select.select([], [], [], 0.05)
            polls += 1
            _drain_stderr(proc)
            if not writable or sent >= len(view):
                continue
            try:
                wrote = os.write(proc.stdin.fileno(), view[sent:])
            except BlockingIOError:
                continue
            except OSError:
                break
            if wrote:
                sent += wrote
        rc = proc.returncode if proc.returncode is not None else proc.wait(timeout=1)
    except Exception:
        if proc.poll() is None:
            proc.kill()
        sys.stderr.write("REFUSED\n")
        return 3
    finally:
        _CHILD = None
        if proc.poll() is None:
            proc.kill()
            try:
                proc.wait(timeout=1)
            except Exception:
                pass
        for pipe in (proc.stdin, proc.stderr):
            try:
                if pipe and not pipe.closed:
                    pipe.close()
            except OSError:
                pass
    if rc == 0:
        return 0
    sys.stderr.write("TIMEOUT\n" if _timed_out(rc) else "REFUSED\n")
    return 3


MAX_ICON = 262144
DESKTOP_LIMIT = 4096
DESKTOP_NAME = "omaputt.desktop"
MARKER_LINE = "X-OmaPutt-Managed=true"
ICON_STEMS = ("omaputt", "omaputt-plugin")
GENERIC_ICON = "applications-games"
ICON_SPECS = (
    ("png", "256x256", "logo-256.png"),
    ("svg", "scalable", "logo.svg"),
)
ICON_FILES = (
    "omaputt.png", "omaputt.svg",
    "omaputt-plugin.png", "omaputt-plugin.svg",
)
EXEC_LINE = "Exec=/usr/bin/omarchy-shell io.github.07dcolem.omaputt openWindow"


def _say(msg):
    if not msg.endswith("\n"):
        msg += "\n"
    sys.stderr.write(msg)


def _root_abs(root):
    return os.path.abspath(root)


def _refuse_symlink(dirfd, name, exc):
    try:
        st = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
    except OSError:
        return
    if stat.S_ISLNK(st.st_mode):
        raise PermissionError("symlink") from exc


def _open_child(dirfd, name, create):
    if not _component(name):
        raise PermissionError("refusing directory")
    created = False
    try:
        nfd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=dirfd)
    except FileNotFoundError:
        if not create:
            raise
        try:
            os.mkdir(name, 0o755, dir_fd=dirfd)
        except FileExistsError:
            created = False
        else:
            created = True
        try:
            nfd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=dirfd)
        except OSError as exc:
            _refuse_symlink(dirfd, name, exc)
            raise
    except OSError as exc:
        _refuse_symlink(dirfd, name, exc)
        raise
    try:
        st = os.fstat(nfd)
        if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.geteuid():
            raise PermissionError("untrusted directory")
        # Only a directory this call created. Never chmod an existing shared dir.
        if created and (st.st_mode & 0o777) != 0o755:
            os.fchmod(nfd, 0o755)
        return nfd
    except BaseException:
        os.close(nfd)
        raise


def open_chain(root, parts, create):
    """Walk parts from root with O_NOFOLLOW. Create missing dirs at 0755 when
    create is set. Never chmod a directory that already existed.
    """
    if not parts or not all(_component(p) for p in parts):
        raise PermissionError("refusing directory chain")
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        for name in parts:
            nfd = _open_child(fd, name, create)
            os.close(fd)
            fd = nfd
        return fd
    except BaseException:
        os.close(fd)
        raise


def icon_path(root, size, filename):
    return os.path.join(
        _root_abs(root), ".local", "share", "icons", "hicolor", size, "apps", filename
    )


def confine_icon(root, path):
    """Return (dir parts, filename) only for an icon path this plugin writes."""
    if not isinstance(path, str) or len(path) > 512 or not path.startswith("/"):
        return None, None
    if "\n" in path or "\r" in path or "\x00" in path or ".." in path.split("/"):
        return None, None
    prefix = os.path.join(_root_abs(root), ".local", "share", "icons", "hicolor") + os.sep
    if not path.startswith(prefix):
        return None, None
    bits = path[len(prefix):].split(os.sep)
    if len(bits) != 3:
        return None, None
    size, apps, filename = bits
    if size not in ("256x256", "scalable") or apps != "apps" or filename not in ICON_FILES:
        return None, None
    parts = [".local", "share", "icons", "hicolor", size, "apps"]
    if os.path.join(_root_abs(root), *parts, filename) != path:
        return None, None
    return parts, filename


def asset_bytes(filename, limit):
    if filename not in ("logo-256.png", "logo.svg"):
        raise PermissionError("asset")
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    fd = os.open(base, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        afd = os.open("assets", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd)
    finally:
        os.close(fd)
    try:
        data = read_file(afd, filename, limit, strict_mode=False)
    finally:
        os.close(afd)
    if not data:
        raise PermissionError("asset")
    return data


def desktop_bytes(icon_name):
    if icon_name not in ("omaputt", "omaputt-plugin", GENERIC_ICON):
        icon_name = GENERIC_ICON
    lines = [
        "[Desktop Entry]",
        "Type=Application",
        "Name=OmaPutt",
        "Comment=Theme-colored mini golf from the Omarchy bar",
        EXEC_LINE,
        "Icon=" + icon_name,
        "Terminal=false",
        "Categories=Game;",
        "StartupNotify=false",
        MARKER_LINE,
        "",
    ]
    return "\n".join(lines).encode("utf-8")


def has_marker(data):
    if not data or len(data) > DESKTOP_LIMIT:
        return False
    try:
        text = data.decode("utf-8")
    except UnicodeError:
        return False
    for line in text.splitlines():
        if line == MARKER_LINE:
            return True
    return False


def peek_desktop(dirfd):
    """Classify omaputt.desktop without following a symlink.
    Returns missing, ours, foreign, or blocked.
    """
    try:
        st = os.stat(DESKTOP_NAME, dir_fd=dirfd, follow_symlinks=False)
    except FileNotFoundError:
        return "missing", None
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
        return "blocked", None
    if st.st_uid != os.geteuid() or st.st_size > DESKTOP_LIMIT:
        return "foreign", None
    try:
        data = read_file(dirfd, DESKTOP_NAME, DESKTOP_LIMIT, strict_mode=False)
    except PermissionError:
        return "foreign", None
    if data is None:
        return "missing", None
    if has_marker(data):
        return "ours", data
    return "foreign", data


def load_record(dirfd):
    """None when no record exists. False when the record cannot be trusted."""
    try:
        raw = read_file(dirfd, "launcher.json", MAX_SMALL, strict_mode=True)
    except PermissionError:
        return False
    if raw is None:
        return None
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError):
        return False
    if not isinstance(doc, dict) or doc.get("version") != 1 or not isinstance(doc.get("icons"), list):
        return False
    rows = []
    for row in doc["icons"]:
        if not isinstance(row, dict):
            return False
        path = row.get("path")
        digest = row.get("sha256")
        if not isinstance(path, str) or not _digest_ok(digest):
            return False
        if len(path) > 512 or "\n" in path or "\r" in path or "\x00" in path:
            return False
        rows.append({"path": path, "sha256": digest})
        if len(rows) > 8:
            return False
    return {"version": 1, "icons": rows}


def owned_map(record):
    if not isinstance(record, dict):
        return {}
    return {row["path"]: row["sha256"] for row in record["icons"]}


def scan_stem(root, stem, owned):
    """free, ours, or taken. PermissionError when the icon tree cannot be scanned."""
    hicolor = [".local", "share", "icons", "hicolor"]
    try:
        fd = open_chain(root, hicolor, create=False)
    except FileNotFoundError:
        # Missing is free. A symlink on the way is not: open_chain already
        # raised PermissionError or OSError for that.
        return "free"
    found_ours = False
    try:
        try:
            sizes = os.listdir(fd)
        except OSError as exc:
            raise PermissionError("icon tree") from exc
        for size in sizes:
            if size.startswith("."):
                continue
            if not _component(size):
                raise PermissionError("icon tree")
            try:
                st = os.stat(size, dir_fd=fd, follow_symlinks=False)
            except OSError as exc:
                raise PermissionError("icon tree") from exc
            if stat.S_ISLNK(st.st_mode):
                raise PermissionError("icon tree")
            if not stat.S_ISDIR(st.st_mode):
                continue
            try:
                sfd = os.open(size, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd)
            except OSError as exc:
                raise PermissionError("icon tree") from exc
            try:
                try:
                    ast = os.stat("apps", dir_fd=sfd, follow_symlinks=False)
                except FileNotFoundError:
                    continue
                except OSError as exc:
                    raise PermissionError("icon tree") from exc
                if stat.S_ISLNK(ast.st_mode) or not stat.S_ISDIR(ast.st_mode):
                    raise PermissionError("icon tree")
                afd = os.open("apps", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=sfd)
                try:
                    try:
                        files = os.listdir(afd)
                    except OSError as exc:
                        raise PermissionError("icon tree") from exc
                    prefix = stem + "."
                    for fn in files:
                        if not fn.startswith(prefix):
                            continue
                        ext = fn[len(prefix):]
                        if not ext or not re.fullmatch(r"[A-Za-z0-9]+", ext):
                            return "taken"
                        try:
                            fst = os.stat(fn, dir_fd=afd, follow_symlinks=False)
                        except OSError as exc:
                            raise PermissionError("icon tree") from exc
                        if stat.S_ISLNK(fst.st_mode) or not stat.S_ISREG(fst.st_mode):
                            raise PermissionError("icon tree")
                        if fst.st_uid != os.geteuid() or fst.st_size > MAX_ICON:
                            return "taken"
                        try:
                            data = read_file(afd, fn, MAX_ICON, strict_mode=False)
                        except PermissionError:
                            return "taken"
                        if data is None:
                            raise PermissionError("icon tree")
                        path = icon_path(root, size, fn)
                        if owned.get(path) == sha256(data):
                            found_ours = True
                            continue
                        return "taken"
                finally:
                    os.close(afd)
            finally:
                os.close(sfd)
    finally:
        os.close(fd)
    return "ours" if found_ours else "free"


def _hold_name(filename):
    hold = ".hold-" + filename
    if not _safe_name(hold) or len(hold) > 80:
        return None
    return hold


def _unlink_hold(dirfd, hold, old_sha):
    try:
        got = read_identity(dirfd, hold, MAX_ICON, strict_mode=False, allow_nlink=True)
    except PermissionError:
        return
    if got is None or sha256(got[0]) != old_sha:
        return
    delete_matching(dirfd, hold, (got[1], got[2], old_sha), MAX_ICON, ".conflict-")


def restore_hold_file(dirfd, filename, hold, old_sha, new_sha):
    """Put the held inode back only when the live name is gone or is still the
    bytes this attempt wrote. The live name is moved aside first. A different
    file is put back and the hold is left in place.
    """
    try:
        held = read_identity(dirfd, hold, MAX_ICON, strict_mode=False, allow_nlink=True)
    except PermissionError:
        return False
    if held is None or sha256(held[0]) != old_sha:
        return False
    prefix = ".conflict-"
    status, take = take_away(dirfd, filename)
    if status != "taken":
        try:
            os.link(hold, filename, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
        except OSError:
            return False
        _unlink_hold(dirfd, hold, old_sha)
        return True
    info = identify_taken(dirfd, take, MAX_ICON)
    if info is not None and info[1] == held[1] and info[2] == held[2] and info[4] == old_sha:
        where, _parked = put_back(dirfd, take, filename, prefix)
        if where != "live":
            return False
        _unlink_hold(dirfd, hold, old_sha)
        return True
    if info is None or info[4] != new_sha:
        put_back(dirfd, take, filename, prefix)
        return False
    try:
        os.link(hold, filename, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
    except FileExistsError:
        _rename_aside(dirfd, take, prefix)
        return False
    except OSError:
        put_back(dirfd, take, filename, prefix)
        return False
    try:
        os.unlink(take, dir_fd=dirfd)
    except OSError:
        pass
    _fsync_dir(dirfd)
    _unlink_hold(dirfd, hold, old_sha)
    return True


def _with_icon_dirs(root, holds, fn):
    for parts, filename, hold, old_sha, new_sha in holds:
        try:
            dfd = open_chain(root, parts, create=False)
        except (OSError, PermissionError, FileNotFoundError):
            continue
        try:
            fn(dfd, filename, hold, old_sha, new_sha)
        finally:
            os.close(dfd)


def restore_holds(root, holds):
    _with_icon_dirs(root, holds, lambda dfd, filename, hold, old_sha, new_sha: restore_hold_file(dfd, filename, hold, old_sha, new_sha))


def release_holds(root, holds):
    _with_icon_dirs(root, holds, lambda dfd, _filename, hold, old_sha, _new_sha: _unlink_hold(dfd, hold, old_sha))


def place_one(dirfd, filename, data, recorded_sha):
    """Return (status, hold). hold is (name, old sha, new sha) after a replace."""
    digest = sha256(data)
    try:
        st = os.stat(filename, dir_fd=dirfd, follow_symlinks=False)
    except FileNotFoundError:
        try:
            publish_mode_new(dirfd, filename, data, 0o644)
        except FileExistsError:
            return "taken", None
        return "created", None
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
        return "taken", None
    if st.st_uid != os.geteuid() or st.st_size > MAX_ICON:
        return "taken", None
    try:
        got = read_identity(dirfd, filename, MAX_ICON, strict_mode=False, allow_nlink=True)
    except PermissionError:
        return "taken", None
    if got is None:
        return "taken", None
    current, dev, ino, _nlink = got
    current_sha = sha256(current)
    if current_sha == digest:
        return "kept", None
    if not (recorded_sha and current_sha == recorded_sha):
        return "taken", None
    hold = _hold_name(filename)
    if not hold:
        return "taken", None
    try:
        os.stat(hold, dir_fd=dirfd, follow_symlinks=False)
        return "taken", None
    except FileNotFoundError:
        pass
    expect = (dev, ino, current_sha)
    status, take = take_away(dirfd, filename)
    if status != "taken":
        return "taken", None
    info = identify_taken(dirfd, take, MAX_ICON)
    if not _expect_match(info, expect):
        put_back(dirfd, take, filename, ".conflict-")
        return "taken", None
    try:
        os.link(take, hold, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
    except OSError:
        put_back(dirfd, take, filename, ".conflict-")
        return "taken", None
    try:
        os.unlink(take, dir_fd=dirfd)
    except OSError:
        pass
    try:
        publish_mode_new(dirfd, filename, data, 0o644)
        checked = read_file(dirfd, filename, MAX_ICON, strict_mode=False)
        if checked != data:
            restore_hold_file(dirfd, filename, hold, current_sha, digest)
            return "taken", None
    except (OSError, PermissionError):
        restore_hold_file(dirfd, filename, hold, current_sha, digest)
        return "taken", None
    return "replaced", (hold, current_sha, digest)


def rollback_created(root, created):
    for parts, filename, digest in reversed(created):
        try:
            dfd = open_chain(root, parts, create=False)
        except (OSError, PermissionError, FileNotFoundError):
            continue
        try:
            try:
                got = read_identity(dfd, filename, MAX_ICON, strict_mode=False, allow_nlink=True)
            except PermissionError:
                continue
            if got is not None and sha256(got[0]) == digest:
                delete_matching(dfd, filename, (got[1], got[2], digest), MAX_ICON, ".conflict-")
        except OSError:
            pass
        finally:
            os.close(dfd)


def install_stem(root, stem, assets, owned):
    created = []
    holds = []
    rows = []

    def abandon():
        restore_holds(root, holds)
        rollback_created(root, created)

    for ext, size, _src in ICON_SPECS:
        data = assets[ext]
        filename = stem + "." + ext
        parts = [".local", "share", "icons", "hicolor", size, "apps"]
        path = icon_path(root, size, filename)
        try:
            dfd = open_chain(root, parts, create=True)
        except FileNotFoundError:
            abandon()
            return None
        except (PermissionError, OSError):
            abandon()
            raise
        try:
            outcome, hold_info = place_one(dfd, filename, data, owned.get(path))
            if outcome == "taken":
                abandon()
                return None
            checked = None
            try:
                checked = read_file(dfd, filename, MAX_ICON, strict_mode=False)
            except PermissionError:
                checked = None
            if checked != data:
                if hold_info:
                    restore_hold_file(dfd, filename, hold_info[0], hold_info[1], hold_info[2])
                abandon()
                return None
            digest = sha256(data)
            if outcome == "created":
                created.append((parts, filename, digest))
            if hold_info:
                holds.append((parts, filename, hold_info[0], hold_info[1], hold_info[2]))
            rows.append({"path": path, "sha256": digest})
        finally:
            os.close(dfd)
    return rows, created, holds


def load_icon_assets():
    assets = {}
    for ext, _size, filename in ICON_SPECS:
        try:
            assets[ext] = asset_bytes(filename, MAX_ICON)
        except (PermissionError, OSError, FileNotFoundError):
            return None
    return assets


def install_icons(root, owned):
    """Return (icon name, record rows, rewrite record, holds).
    An empty icon name means the desktop file uses the generic icon.
    """
    assets = load_icon_assets()
    if not assets:
        return "", [], False, []
    chosen = None
    try:
        for stem in ICON_STEMS:
            state = scan_stem(root, stem, owned)
            if state in ("free", "ours"):
                chosen = stem
                break
    except (PermissionError, OSError):
        return "", [], False, []
    if chosen is None:
        return "", [], True, []
    try:
        placed = install_stem(root, chosen, assets, owned)
    except (PermissionError, OSError):
        return "", [], False, []
    if placed is None and chosen == ICON_STEMS[0]:
        try:
            state = scan_stem(root, ICON_STEMS[1], owned)
            if state in ("free", "ours"):
                placed = install_stem(root, ICON_STEMS[1], assets, owned)
                chosen = ICON_STEMS[1]
        except (PermissionError, OSError):
            return "", [], False, []
    if not placed:
        return "", [], True, []
    rows, _created, holds = placed
    return chosen, rows, True, holds


def _record_bytes(rows):
    doc = {"version": 1, "icons": rows}
    return json.dumps(doc, separators=(",", ":"), sort_keys=True).encode("utf-8")


def _park_bytes(dirfd, prefix, data):
    """No-clobber hidden copy. Returns the new name, or None."""
    if data is None:
        return None
    for _attempt in range(3):
        dest = prefix + os.urandom(6).hex()
        try:
            publish_new(dirfd, dest, data)
        except OSError:
            continue
        return dest
    return None


def _say_record_conflict(kept):
    if kept:
        _say("conflict: the launcher record changed while saving; the previous version is kept as %s" % kept)
    else:
        _say("conflict: the launcher record changed while saving; left it in place")


def write_record(dirfd, rows, old_raw):
    """Replace launcher.json only while it is still `old_raw` (or still absent)."""
    data = _record_bytes(rows)
    try:
        got = read_identity(dirfd, "launcher.json", MAX_SMALL, strict_mode=True)
    except PermissionError as exc:
        raise OSError("launcher record refused") from exc
    if old_raw is None:
        if got is not None:
            raise OSError("launcher record changed")
        publish_new(dirfd, "launcher.json", data)
        return
    if got is None or got[0] != old_raw:
        raise OSError("launcher record changed")
    kind, _parked = replace_matching(
        dirfd, "launcher.json", data, 0o600,
        (got[1], got[2], sha256(got[0])), MAX_SMALL, ".conflict-launcher-",
    )
    if kind == "gone":
        publish_new(dirfd, "launcher.json", data)
        return
    if kind != "replaced":
        raise OSError("launcher record changed")


def restore_record(dirfd, old_raw, rows):
    """Undo launcher.json only while the moved-aside file is still the record this attempt wrote."""
    new_raw = _record_bytes(rows)
    prefix = ".conflict-launcher-"
    try:
        got = read_identity(dirfd, "launcher.json", MAX_SMALL, strict_mode=True)
    except PermissionError:
        _say_record_conflict(_park_bytes(dirfd, prefix, old_raw))
        return
    if got is None:
        if old_raw is not None:
            try:
                publish_new(dirfd, "launcher.json", old_raw)
            except OSError:
                pass
        return
    body, dev, ino, _nlink = got
    if old_raw is not None and body == old_raw:
        return
    if body != new_raw:
        _say_record_conflict(_park_bytes(dirfd, prefix, old_raw))
        return
    expect = (dev, ino, sha256(body))
    if old_raw is None:
        kind, _parked = delete_matching(dirfd, "launcher.json", expect, MAX_SMALL, prefix)
        if kind not in ("deleted", "gone"):
            _say_record_conflict(_park_bytes(dirfd, prefix, old_raw))
        return
    kind, parked = replace_matching(
        dirfd, "launcher.json", old_raw, 0o600, expect, MAX_SMALL, prefix
    )
    if kind == "gone":
        try:
            publish_new(dirfd, "launcher.json", old_raw)
        except OSError:
            _say_record_conflict(_park_bytes(dirfd, prefix, old_raw))
        return
    if kind != "replaced":
        _say_record_conflict(parked or _park_bytes(dirfd, prefix, old_raw))


def write_desktop(dirfd, data):
    kind, current = peek_desktop(dirfd)
    if kind == "blocked":
        _say("Refused a symlink in the launcher path.")
        return 3
    if kind == "foreign":
        _say("Left the existing launcher file in place.")
        return 3
    if kind == "ours" and current == data:
        return 0
    if kind == "missing":
        try:
            publish_mode_new(dirfd, DESKTOP_NAME, data, 0o644)
        except FileExistsError:
            kind, current = peek_desktop(dirfd)
            if kind == "ours" and current == data:
                return 0
            if kind != "ours":
                _say("Left the existing launcher file in place.")
                return 3
        else:
            try:
                checked = read_file(dirfd, DESKTOP_NAME, DESKTOP_LIMIT, strict_mode=False)
            except PermissionError:
                _say("Left the existing launcher file in place.")
                return 3
            if checked != data:
                _say("Left the existing launcher file in place.")
                return 3
            return 0
    if kind == "ours":
        again, current = peek_desktop(dirfd)
        if again != "ours":
            _say("Left the existing launcher file in place.")
            return 3
        if current == data:
            return 0
        try:
            got = read_identity(dirfd, DESKTOP_NAME, DESKTOP_LIMIT, strict_mode=False, allow_nlink=True)
        except PermissionError:
            _say("Left the existing launcher file in place.")
            return 3
        if got is None or got[0] != current or not has_marker(got[0]):
            _say("Left the existing launcher file in place.")
            return 3
        kind_r, _parked = replace_matching(
            dirfd, DESKTOP_NAME, data, 0o644,
            (got[1], got[2], sha256(got[0])), DESKTOP_LIMIT, ".conflict-desktop-",
        )
        if kind_r != "replaced":
            _say("Left the existing launcher file in place.")
            return 3
        try:
            checked = read_file(dirfd, DESKTOP_NAME, DESKTOP_LIMIT, strict_mode=False)
        except PermissionError:
            _say("Left the existing launcher file in place.")
            return 3
        if checked != data:
            _say("Left the existing launcher file in place.")
            return 3
        return 0
    _say("Left the existing launcher file in place.")
    return 3


def rollback_new_icons(root, rows, owned):
    created = []
    for row in rows:
        if owned.get(row["path"]) == row["sha256"]:
            continue
        parts, filename = confine_icon(root, row["path"])
        if parts is None:
            continue
        created.append((parts, filename, row["sha256"]))
    rollback_created(root, created)


def remove_icon(root, row):
    parts, filename = confine_icon(root, row.get("path") if isinstance(row, dict) else "")
    if parts is None:
        return False
    try:
        dfd = open_chain(root, parts, create=False)
    except FileNotFoundError:
        return True
    except (PermissionError, OSError):
        return False
    try:
        try:
            st = os.stat(filename, dir_fd=dfd, follow_symlinks=False)
        except FileNotFoundError:
            return True
        if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid():
            return False
        try:
            got = read_identity(dfd, filename, MAX_ICON, strict_mode=False, allow_nlink=True)
        except PermissionError:
            return False
        if got is None or sha256(got[0]) != row["sha256"]:
            return False
        kind, _parked = delete_matching(
            dfd, filename, (got[1], got[2], row["sha256"]), MAX_ICON, ".conflict-"
        )
        return kind in ("deleted", "gone")
    except OSError:
        return False
    finally:
        os.close(dfd)


def hicolor_has_index(root):
    """True when the user hicolor directory has a regular index.theme."""
    try:
        fd = open_chain(root, [".local", "share", "icons", "hicolor"], create=False)
    except (FileNotFoundError, PermissionError, OSError):
        return False
    try:
        try:
            st = os.stat("index.theme", dir_fd=fd, follow_symlinks=False)
        except OSError:
            return False
        return stat.S_ISREG(st.st_mode)
    finally:
        os.close(fd)


def cache_binary():
    return "/usr/bin/gtk-update-icon-cache"


def _cache_bin_ok(path):
    if path != "/usr/bin/gtk-update-icon-cache":
        return False
    try:
        st = os.lstat(path)
    except OSError:
        return False
    if not (stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode)):
        return False
    return os.path.isfile(path)


def refresh_icon_cache(root, had_index=False):
    """Best-effort gtk-update-icon-cache. Never raises and never changes the toggle result."""
    try:
        if not had_index and not hicolor_has_index(root):
            return
        binary = cache_binary()
        if not _cache_bin_ok(binary):
            return
        directory = os.path.join(_root_abs(root), ".local", "share", "icons", "hicolor")
        if os.path.islink(directory) or not os.path.isdir(directory):
            return
        subprocess.run(
            [binary, "-q", "-t", directory],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=2,
            check=False,
            env={"PATH": "/usr/bin"},
        )
    except Exception:
        return


def drop_icon_record(dirfd):
    """Remove launcher.json when the file moved aside is still this plugin's icon record.
    A symlink, hard link, or unexpected file is left in place.
    """
    try:
        got = read_identity(dirfd, "launcher.json", MAX_SMALL, strict_mode=True)
    except PermissionError:
        return False
    if got is None:
        return True
    raw, dev, ino, nlink = got
    if nlink != 1:
        return False
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError):
        return False
    if not isinstance(doc, dict) or doc.get("version") != 1 or not isinstance(doc.get("icons"), list):
        return False
    kind, _parked = delete_matching(
        dirfd, "launcher.json", (dev, ino, sha256(raw)), MAX_SMALL, ".conflict-launcher-"
    )
    return kind in ("deleted", "gone")


def _launcher_on(root):
    had_index = hicolor_has_index(root)
    try:
        return _launcher_on_locked(root)
    finally:
        refresh_icon_cache(root, had_index)


def _launcher_on_locked(root):
    state_fd = plugin_dir(root)
    lock = open_lock(state_fd)
    app_fd = None
    try:
        record = load_record(state_fd)
        owned = owned_map(record) if isinstance(record, dict) else {}
        try:
            old_raw = read_file(state_fd, "launcher.json", MAX_SMALL, strict_mode=True)
        except PermissionError:
            old_raw = None
        try:
            app_fd = open_chain(root, [".local", "share", "applications"], create=True)
        except FileNotFoundError:
            _say("Refused a symlink in the launcher path.")
            return 3
        except PermissionError:
            _say("Refused a symlink in the launcher path.")
            return 3
        kind, _current = peek_desktop(app_fd)
        if kind == "blocked":
            _say("Refused a symlink in the launcher path.")
            return 3
        if kind == "foreign":
            _say("Left the existing launcher file in place.")
            return 3
        icon_name, rows, update_record, holds = install_icons(root, owned)
        if not icon_name:
            icon_name = GENERIC_ICON
        rc = write_desktop(app_fd, desktop_bytes(icon_name))
        if rc != 0:
            restore_holds(root, holds)
            rollback_new_icons(root, rows, owned)
            return rc
        if update_record:
            try:
                write_record(state_fd, rows, old_raw)
            except (OSError, PermissionError):
                restore_holds(root, holds)
                rollback_new_icons(root, rows, owned)
                restore_record(state_fd, old_raw, rows)
                _say("Left an icon in place.")
                return 3
        release_holds(root, holds)
        return 0
    finally:
        if app_fd is not None:
            os.close(app_fd)
        os.close(lock)
        os.close(state_fd)


def _launcher_off(root):
    had_index = hicolor_has_index(root)
    try:
        return _launcher_off_locked(root)
    finally:
        refresh_icon_cache(root, had_index)


def _launcher_off_locked(root):
    state_fd = plugin_dir(root)
    lock = open_lock(state_fd)
    app_fd = None
    try:
        record = load_record(state_fd)
        rc = 0
        try:
            app_fd = open_chain(root, [".local", "share", "applications"], create=False)
        except FileNotFoundError:
            app_fd = None
        except PermissionError:
            _say("Refused a symlink in the launcher path.")
            return 3
        if app_fd is not None:
            kind, _current = peek_desktop(app_fd)
            if kind == "ours":
                try:
                    got = read_identity(
                        app_fd, DESKTOP_NAME, DESKTOP_LIMIT, strict_mode=False, allow_nlink=True
                    )
                except PermissionError:
                    _say("Left the existing launcher file in place.")
                    rc = 3
                    got = None
                if got is not None and has_marker(got[0]):
                    kind_del, _parked = delete_matching(
                        app_fd, DESKTOP_NAME, (got[1], got[2], sha256(got[0])),
                        DESKTOP_LIMIT, ".conflict-desktop-",
                    )
                    if kind_del not in ("deleted", "gone"):
                        _say("Left the existing launcher file in place.")
                        rc = 3
                elif got is not None:
                    _say("Left the existing launcher file in place.")
                    rc = 3
            elif kind == "missing":
                pass
            elif kind == "blocked":
                _say("Refused a symlink in the launcher path.")
                rc = 3
            else:
                _say("Left the existing launcher file in place.")
                rc = 3
        if record is False:
            _say("Left an icon in place.")
            return 3
        if isinstance(record, dict):
            for row in record["icons"]:
                if not remove_icon(root, row):
                    _say("Left an icon in place.")
                    rc = 3
            if not drop_icon_record(state_fd):
                _say("Left the icon record in place.")
                rc = 3
        return rc
    finally:
        if app_fd is not None:
            os.close(app_fd)
        os.close(lock)
        os.close(state_fd)


def _launcher_refused(exc):
    if isinstance(exc, PermissionError):
        return True
    return isinstance(exc, OSError) and exc.errno == errno.ELOOP


def op_launcher_on(root):
    base = root or home_dir()
    try:
        return _launcher_on(base)
    except (PermissionError, OSError) as exc:
        if not _launcher_refused(exc):
            raise
        _say("Refused a symlink in the launcher path.")
        return 3


def op_launcher_off(root):
    base = root or home_dir()
    try:
        return _launcher_off(base)
    except (PermissionError, OSError) as exc:
        if not _launcher_refused(exc):
            raise
        _say("Refused a symlink in the launcher path.")
        return 3


def main(argv, root=None):
    if len(argv) < 2:
        return 2
    op = argv[1]
    arg = argv[2] if len(argv) > 2 else ""
    try:
        if op == "read" and arg in SMALL_NAME:
            return op_read_small(root, arg)
        if op == "write" and arg in SMALL_NAME:
            return op_write_small(root, arg)
        if op == "read-course":
            return op_read_course(root, arg)
        if op == "write-course":
            return op_write_course(root, arg)
        if op == "delete-course":
            return op_delete_course(root, arg)
        if op == "list-courses":
            return op_list_courses(root)
        if op == "list-inbox":
            return op_list_inbox(root)
        if op == "read-inbox":
            return op_read_inbox(root, arg)
        if op == "write-export":
            return op_write_export(root, arg)
        if op == "read-theme":
            return op_read_theme(root)
        if op == "paste":
            return op_paste()
        if op == "copy":
            return op_copy()
        if op == "launcher-on":
            return op_launcher_on(root)
        if op == "launcher-off" or op == "launcher-remove":
            return op_launcher_off(root)
    except PermissionError:
        sys.stderr.write("REFUSED\n")
        return 3
    except ValueError:
        sys.stderr.write("OVERSIZE\n")
        return 3
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            sys.stderr.write("REFUSED\n")
            return 3
        sys.stderr.write("REFUSED\n")
        return 3
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
