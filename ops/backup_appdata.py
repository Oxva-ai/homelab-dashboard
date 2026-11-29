#!/usr/bin/env python3
"""Create and retain verified homelab AppData archives."""

import argparse
from datetime import datetime, timezone
import fcntl
from fnmatch import fnmatchcase
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import zlib

from backup_integrity import (
    BackupError, SQLITE_HEADER, check_archive, checksum, manifest_path,
    snapshot, write_file_atomic,
)


EXCLUSIONS = (
    "jellyfin/config/cache", "jellyfin/config/.cache", "jellyfin/config/transcodes",
    "jellyfin/config/log", "*/MediaCover", "*/logs", "adguard/work/data/querylog*",
    "*.log", "dashboard-app/web/dist", "*/ipc-socket", "*/node_modules",
)
SQLITE_SIDECARS = ("-wal", "-shm", "-journal")
ARCHIVE_NAME = re.compile(r"appdata-\d{4}-\d{2}-\d{2}(?:-\d{6}(?:-\d+)?)?\.tar\.gz")
KEEP_ARCHIVES = 7


class SourceChanged(BackupError):
    """An inventoried file disappeared while the archive was being written."""


def excluded(relative):
    # The original GNU tar patterns are unanchored. Test each path suffix.
    suffixes = ["/".join(relative.parts[index:]) for index in range(len(relative.parts))]
    return any(fnmatchcase(suffix, pattern) for suffix in suffixes for pattern in EXCLUSIONS)


def inventory(source):
    regular_members = []
    databases = {}

    def visit(path):
        relative = path.relative_to(source)
        if excluded(relative):
            return
        member = Path("AppData", relative).as_posix()
        try:
            metadata = path.lstat()
            if stat.S_ISDIR(metadata.st_mode):
                regular_members.append(member)
                for child in sorted(path.iterdir()):
                    visit(child)
            elif stat.S_ISREG(metadata.st_mode):
                with path.open("rb") as stream:
                    header = stream.read(len(SQLITE_HEADER))
                if header == SQLITE_HEADER:
                    databases[relative] = metadata
                else:
                    regular_members.append(member)
            elif stat.S_ISLNK(metadata.st_mode):
                regular_members.append(member)
        except FileNotFoundError:
            # Transient files may disappear while enumerating the live tree.
            return

    visit(source)
    if not databases:
        raise BackupError("no live SQLite databases found in the backup scope")
    sidecars = {
        Path("AppData", database).as_posix() + suffix
        for database in databases for suffix in SQLITE_SIDECARS
    }
    return [name for name in regular_members if name not in sidecars], databases


def write_members(path, names):
    with path.open("wb") as stream:
        for name in names:
            stream.write(os.fsencode(name) + b"\0")


def create_archive(source, work):
    members, databases = inventory(source)
    original_list = work / "original.txt"
    snapshot_list = work / "snapshots.txt"
    write_members(original_list, members)
    for database, metadata in databases.items():
        staged = work / "snapshots" / database
        staged.parent.mkdir(parents=True, exist_ok=True)
        snapshot(source / database, staged)
        os.chown(staged, metadata.st_uid, metadata.st_gid)
        staged.chmod(stat.S_IMODE(metadata.st_mode))
    write_members(snapshot_list, [Path("snapshots", db).as_posix() for db in databases])

    archive = work / "backup.tar.gz"
    # Use explicit null-separated input lists so file names cannot be parsed
    # as tar options. The transform renames staged DB members only.
    with archive.open("wb") as stream:
        result = subprocess.run(
            ["tar", "--create", "--gzip", "--file=-", "--no-recursion", "--null",
             "--warning=no-file-changed", "--transform=flags=r;s,^snapshots/,AppData/,",
             "-C", str(source.parent), "-T", str(original_list),
             "-C", str(work), "-T", str(snapshot_list)],
            stdout=stream, stderr=subprocess.PIPE, check=False,
        )
        if result.returncode >= 2 or result.returncode < 0:
            lines = result.stderr.splitlines()
            if lines and b'Cannot stat: No such file or directory' in result.stderr and all(
                line.endswith(b'Cannot stat: No such file or directory')
                or line == b'tar: Exiting with failure status due to previous errors'
                for line in lines
            ):
                raise SourceChanged('A live file disappeared during backup')
            raise BackupError(f"GNU tar failed with exit status {result.returncode}")
        stream.flush()
        os.fsync(stream.fileno())
    archive.chmod(0o600)
    expected = {Path("AppData", db).as_posix() for db in databases}
    with archive.open("rb") as stream:
        digest = checksum(stream)
        stream.seek(0)
        count = check_archive(stream, expected)
    if count != len(expected):
        raise BackupError("archive contains SQLite databases absent from the snapshot inventory")
    return archive, digest, count


def available_name(destination):
    now = datetime.now()
    candidates = [now.strftime("%Y-%m-%d"), now.strftime("%Y-%m-%d-%H%M%S")]
    for index in range(1000):
        stamp = candidates[index] if index < 2 else f"{candidates[1]}-{index - 1}"
        target = destination / f"appdata-{stamp}.tar.gz"
        if not os.path.lexists(target) and not os.path.lexists(manifest_path(target)):
            return target
    raise BackupError("could not allocate an unused archive name")


def sync_directory(path):
    descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def promote(archive, digest, target):
    manifest = manifest_path(target)
    write_file_atomic(manifest, digest + "\n", 0o600)
    try:
        os.link(archive, target)
    except OSError:
        manifest.unlink()
        raise
    sync_directory(target.parent)


def prune(destination, latest):
    if any(not path.is_file() or path.is_symlink()
           for path in (latest, manifest_path(latest))):
        raise BackupError("verified archive pair is unavailable before retention")
    candidates = []
    for path in destination.iterdir():
        manifest = manifest_path(path)
        if (path != latest and ARCHIVE_NAME.fullmatch(path.name)
                and path.is_file() and not path.is_symlink()
                and manifest.is_file() and not manifest.is_symlink()):
            metadata = path.stat()
            if metadata.st_uid == os.geteuid() and manifest.stat().st_uid == os.geteuid():
                candidates.append((metadata.st_mtime_ns, path))
    for _, path in sorted(candidates, reverse=True)[KEEP_ARCHIVES - 1:]:
        path.unlink()
        manifest_path(path).unlink()
    sync_directory(destination)


def run_backup(args):
    os.umask(0o077)
    source = args.source.resolve()
    destination = args.destination.resolve()
    if source.name != "AppData" or not source.is_dir():
        raise BackupError("backup source must be an existing AppData directory")
    if source == destination or source in destination.parents:
        raise BackupError("backup destination must be outside the source tree")
    if args.require_mount:
        mount = args.require_mount.resolve()
        if not os.path.ismount(mount) or mount not in destination.parents:
            raise BackupError("backup destination is outside the required mounted volume")
    destination.mkdir(exist_ok=True, parents=True)
    lock = os.open(destination / ".verified-backup.lock",
                   os.O_CREAT | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    try:
        metadata = os.fstat(lock)
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != os.geteuid():
            raise BackupError("backup lock file is not controlled by the backup worker")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        target = available_name(destination)
        for attempt in range(3):
            try:
                with tempfile.TemporaryDirectory(prefix=".verified-backup-", dir=destination) as directory:
                    archive, digest, count = create_archive(source, Path(directory))
                    promote(archive, digest, target)
                break
            except SourceChanged:
                if attempt == 2:
                    raise
                time.sleep(2)
        if not args.no_prune:
            prune(destination, target)
        return target.name, f"SHA-256 and isolated SQLite integrity checks passed for {count} databases"
    finally:
        os.close(lock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path("/srv/appdata"))
    parser.add_argument("--destination", type=Path, default=Path("/mnt/backups"))
    parser.add_argument("--require-mount", type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--no-prune", action="store_true")
    args = parser.parse_args()
    name = None
    ok = False
    try:
        name, details = run_backup(args)
        ok = True
    except BlockingIOError:
        print("Another verified backup is running", file=sys.stderr)
        return 1
    except BackupError as error:
        details = str(error)
    except (OSError, ValueError, EOFError, sqlite3.Error, tarfile.TarError, zlib.error) as error:
        details = f"Backup operation failed ({type(error).__name__})"
    if args.report:
        report = {"verifiedAt": datetime.now(timezone.utc).isoformat(),
                  "ok": ok, "archive": name, "details": details}
        try:
            write_file_atomic(args.report, json.dumps(report) + "\n", 0o644, replace=True)
        except OSError as error:
            print(f"Could not publish verification status ({type(error).__name__})", file=sys.stderr)
            return 1
    print(details, file=sys.stdout if ok else sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
