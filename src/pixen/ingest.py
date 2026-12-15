"""Local file access for the evidence API. Validate names and the opened file."""

import os
import stat
from pathlib import Path

from .engines import MAX_SIZE
from .schemas import Error


def denied():
    return Error(
        "PATH_DENIED", "Choose a regular local file inside the allowed directory."
    )


def _absolute(value, base=None):
    name = os.fspath(value)
    portable = name.replace("\\", "/")
    if not name or portable.startswith("//") or "://" in portable or "\0" in name:
        raise denied()
    path = Path(name)
    if os.name == "nt":
        import ctypes

        # Drive-relative names, alternate streams, DOS devices and remote drives.
        if (path.anchor and not path.is_absolute()) or ":" in portable[
            len(path.drive) :
        ]:
            raise denied()
        if any(
            Path(part).is_reserved() or part.endswith((" ", "."))
            for part in path.parts
            if part not in (path.anchor, "..")
        ):
            raise denied()
    if not path.is_absolute():
        path = (base or Path.cwd()) / path
    if ".." in path.parts and base is not None:
        raise denied()
    path = Path(os.path.abspath(path))
    if os.name == "nt" and ctypes.windll.kernel32.GetDriveTypeW(path.anchor) not in (
        2,
        3,
        6,
    ):
        raise denied()
    return path


def _check(path):
    for item in (*reversed(path.parents), path):
        info = item.lstat()
        if (
            stat.S_ISLNK(info.st_mode)
            or getattr(info, "st_file_attributes", 0)
            & stat.FILE_ATTRIBUTE_REPARSE_POINT
        ):
            raise denied()
    if path.resolve(strict=True) != path:
        raise denied()
    return info


def _snapshot(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


class LocalFiles:
    def __init__(self, root=None):
        self.root = None
        if root is not None:
            try:
                self.root = _absolute(root)
                self.identity = _check(self.root)
                if not stat.S_ISDIR(self.identity.st_mode):
                    raise denied()
            except (OSError, ValueError, RuntimeError) as exc:
                raise denied() from exc

    def _validate(self, path):
        if self.root is not None and (
            not path.is_relative_to(self.root)
            or not os.path.samestat(self.identity, _check(self.root))
        ):
            raise denied()
        info = _check(path)
        if not stat.S_ISREG(info.st_mode) or (self.root and info.st_nlink != 1):
            raise denied()
        if info.st_size > MAX_SIZE:
            raise Error("IMAGE_TOO_LARGE", "File exceeds 25 MiB.")
        return _snapshot(info)

    def read(self, value):
        try:
            path = _absolute(value, self.root)
            before = self._validate(path)
            flags = (
                os.O_RDONLY
                | getattr(os, "O_BINARY", 0)
                | getattr(os, "O_NOFOLLOW", 0)
                | getattr(os, "O_NONBLOCK", 0)
            )
            with os.fdopen(os.open(path, flags), "rb") as stream:
                # On Windows lstat and fstat can expose different ctime semantics.
                # Compare device/file ID, size and mtime across views, ctime within each.
                opened = _snapshot(os.fstat(stream.fileno()))
                if opened[:4] != before[:4] or self._validate(path) != before:
                    raise denied()
                data = stream.read(MAX_SIZE + 1)
                if (
                    _snapshot(os.fstat(stream.fileno())) != opened
                    or self._validate(path) != before
                    or len(data) != before[2]
                ):
                    raise denied()
                return data
        except (OSError, ValueError, RuntimeError) as exc:
            raise denied() from exc
