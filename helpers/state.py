#!/usr/bin/python3
"""OmaPutt state helper. Invoked as /usr/bin/python3 -I -S helpers/state.py <op> [name].

Payloads arrive on stdin and leave on stdout. Nothing private is placed on argv.
The state directory is ~/.local/state/omarchy/omaputt, walked from the passwd
home with O_NOFOLLOW. Writes are exclusive temps, fsync, then rename.
"""
import errno
import fcntl
import hashlib
import json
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


def open_lock(dirfd):
    """flock a 0600 regular lock we own. Never chmod an existing inode."""
    name = ".lock"
    fd = None
    try:
        fd = os.open(name, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=dirfd)
    except FileExistsError:
        try:
            st_path = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
        except OSError as exc:
            raise PermissionError("lock refused") from exc
        try:
            fd = os.open(name, os.O_RDWR | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=dirfd)
        except OSError as exc:
            raise PermissionError("lock refused") from exc
        st = os.fstat(fd)
        mode = st.st_mode & 0o777
        if (not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid() or st.st_nlink != 1
                or mode != 0o600 or st.st_ino != st_path.st_ino):
            os.close(fd)
            raise PermissionError("lock refused")
    else:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or (st.st_mode & 0o777) != 0o600:
            os.close(fd)
            raise PermissionError("lock refused")
    fcntl.flock(fd, fcntl.LOCK_EX)
    return fd


def _safe_name(name):
    return bool(_component(name) or INBOX_RE.fullmatch(name or "") or HOLD_RE.fullmatch(name or ""))


def read_file(dirfd, name, limit, strict_mode=True):
    if not _safe_name(name):
        raise PermissionError("refusing name")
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
        if strict_mode and (st.st_nlink != 1 or (st.st_mode & 0o077)):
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
        return data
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


def publish_replace(dirfd, name, data):
    """Replace a name we already own. rename does not follow a symlink."""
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


def op_write_small(root, which):
    name = SMALL_NAME.get(which)
    if not name:
        return 2
    data = _read_stdin(MAX_SMALL)
    try:
        doc = json.loads(data.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError):
        return 3
    if not isinstance(doc, dict) or doc.get("version") != 1:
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
            current = read_file(cdfd, name, MAX_COURSE, strict_mode=True)
        except PermissionError:
            return 3
        recorded = index["courses"].get(cid)
        if current is None:
            if len(index["courses"]) >= MAX_COURSES:
                return 3
            publish_new(cdfd, name, data)
            checked = read_file(cdfd, name, MAX_COURSE, strict_mode=True)
            if checked != data or sha256(checked) != digest:
                try:
                    os.unlink(name, dir_fd=cdfd)
                except OSError:
                    pass
                return 3
            index["courses"][cid] = digest
            try:
                _write_index(dfd, index)
            except Exception:
                try:
                    os.unlink(name, dir_fd=cdfd)
                except OSError:
                    pass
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
        os.link(name, hold, src_dir_fd=cdfd, dst_dir_fd=cdfd, follow_symlinks=False)
        try:
            publish_replace(cdfd, name, data)
            checked = read_file(cdfd, name, MAX_COURSE, strict_mode=True)
            if checked != data:
                raise OSError("readback mismatch")
            index["courses"][cid] = digest
            _write_index(dfd, index)
        except Exception:
            _restore_hold(cdfd, name, hold, recorded)
            return 3
        try:
            os.unlink(hold, dir_fd=cdfd)
        except OSError:
            pass
        return 0
    finally:
        if cdfd is not None:
            os.close(cdfd)
        os.close(lock)
        os.close(dfd)


def _restore_hold(cdfd, name, hold, old_digest):
    """Put the held inode back only if it is still the recorded bytes and
    the destination is still the inode this attempt wrote (or the name is gone).
    """
    try:
        held = read_file(cdfd, hold, MAX_COURSE, strict_mode=True)
    except PermissionError:
        return
    if held is None or sha256(held) != old_digest:
        return
    try:
        live = read_file(cdfd, name, MAX_COURSE, strict_mode=True)
    except PermissionError:
        return
    if live is None:
        try:
            os.link(hold, name, src_dir_fd=cdfd, dst_dir_fd=cdfd, follow_symlinks=False)
        except OSError:
            pass
        return
    # Destination still present: link the hold over it only when we can
    # replace via rename of a fresh link of the hold, and only if live is
    # not already the old bytes.
    if sha256(live) == old_digest:
        return
    tmp = ".restore." + os.urandom(6).hex()
    try:
        os.link(hold, tmp, src_dir_fd=cdfd, dst_dir_fd=cdfd, follow_symlinks=False)
        os.rename(tmp, name, src_dir_fd=cdfd, dst_dir_fd=cdfd)
        os.fsync(cdfd)
    except OSError:
        try:
            os.unlink(tmp, dir_fd=cdfd)
        except OSError:
            pass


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
            current = read_file(cdfd, name, MAX_COURSE, strict_mode=True)
            if current is None:
                index["courses"].pop(cid, None)
                _write_index(dfd, index)
                return 0
            if sha256(current) != recorded:
                sys.stderr.write("kept course that does not match\n")
                return 3
            os.unlink(name, dir_fd=cdfd)
            os.fsync(cdfd)
        finally:
            os.close(cdfd)
        index["courses"].pop(cid, None)
        _write_index(dfd, index)
        return 0
    finally:
        os.close(lock)
        os.close(dfd)


def _list_json(dirfd, pattern, limit, suffix_ok):
    names = []
    try:
        entries = os.listdir(dirfd)
    except OSError:
        return None
    entries.sort()
    for name in entries:
        if name.startswith("."):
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
                current = read_file(xfd, name, MAX_COURSE, strict_mode=True)
            except PermissionError:
                return 3
            recorded = index["exports"].get(cid)
            if current is None:
                publish_new(xfd, name, data)
            elif _digest_ok(recorded) and sha256(current) == recorded:
                publish_replace(xfd, name, data)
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


def op_paste(wl_paste="/usr/bin/wl-paste"):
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


def op_copy():
    data = _read_stdin(MAX_CLIP)
    global _CHILD
    if _STOP:
        return 130
    proc = subprocess.Popen(
        ["/usr/bin/timeout", "-k", "1", "3", "/usr/bin/wl-copy", "--sensitive"],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    _CHILD = proc
    try:
        proc.stdin.write(data)
        proc.stdin.close()
        rc = proc.wait(timeout=4)
    except Exception:
        proc.kill()
        return 3
    finally:
        _CHILD = None
    return 0 if rc == 0 else 3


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
