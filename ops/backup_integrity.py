#!/usr/bin/env python3
"""Snapshot live SQLite files and verify configuration archives in isolation."""

import argparse
from contextlib import closing
from datetime import datetime, timezone
import gzip
import hashlib
import hmac
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import sys
import tarfile
import tempfile
import time
import zlib


SQLITE_HEADER = b"SQLite format 3\x00"
CHUNK_SIZE = 1024 * 1024


class BackupError(Exception):
    pass


def checksum(stream):
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(CHUNK_SIZE), b""):
        digest.update(chunk)
    return digest.hexdigest()


def read_only_database(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)


def check_database(connection):
    if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise BackupError("SQLite integrity_check failed")


def snapshot(source, target):
    # Reject accidental creation of an empty database and avoid changing a live
    # path. Publishing by hard link keeps an existing destination intact.
    with source.open("rb") as stream:
        if stream.read(len(SQLITE_HEADER)) != SQLITE_HEADER:
            raise BackupError("snapshot source is not a SQLite database")
    deadline = time.monotonic() + 120

    def check_deadline(_status, _remaining, _total):
        if time.monotonic() > deadline:
            raise BackupError("SQLite snapshot exceeded its time budget")

    with tempfile.TemporaryDirectory(dir=target.parent) as directory:
        staged = Path(directory) / "snapshot"
        with closing(read_only_database(source)) as live, closing(sqlite3.connect(staged)) as copy:
            live.backup(copy, pages=256, progress=check_deadline, sleep=0.1)
            if copy.execute("PRAGMA journal_mode=DELETE").fetchone() != ("delete",):
                raise BackupError("could not make a standalone SQLite snapshot")
            check_database(copy)
        with staged.open("r+b") as stream:
            os.fsync(stream.fileno())
        staged.chmod(0o600)
        os.link(staged, target)


def canonical_name(name):
    path = PurePosixPath(name)
    if path.is_absolute() or ".." in path.parts or "\\" in name:
        raise BackupError("archive contains an unsafe member name")
    return path.as_posix()


def check_archive(stream, expected):
    found = set()
    seen = set()
    sidecars = set()
    with tempfile.TemporaryDirectory() as directory:
        database = Path(directory) / "restore.db"
        with gzip.GzipFile(fileobj=stream) as compressed:
            with tarfile.open(fileobj=compressed, mode="r|") as archive:
                for member in archive:
                    name = canonical_name(member.name)
                    if member.isdir():
                        continue
                    if name in seen:
                        raise BackupError("archive contains duplicate file entries")
                    seen.add(name)
                    if name.endswith(("-wal", "-shm", "-journal")):
                        sidecars.add(name)
                    if not member.isfile():
                        continue
                    with archive.extractfile(member) as entry:
                        header = entry.read(len(SQLITE_HEADER))
                        if header != SQLITE_HEADER:
                            continue
                        with database.open("wb") as destination:
                            destination.write(header)
                            shutil.copyfileobj(entry, destination, CHUNK_SIZE)
                    # Only copy regular SQLite data to a fixed private path.
                    # Never extract the archive tree or follow archived links.
                    with closing(read_only_database(database)) as restored:
                        check_database(restored)
                    database.unlink()
                    found.add(name)
            # Consume the gzip trailer so its CRC and size are checked.
            while compressed.read(CHUNK_SIZE):
                pass
    for name in found:
        if any(name + suffix in sidecars for suffix in ("-wal", "-shm", "-journal")):
            raise BackupError("archive contains SQLite sidecars alongside a database")
    if expected - found:
        raise BackupError("archive is missing required SQLite databases")
    return len(found)


def manifest_path(archive):
    return archive.with_name(archive.name + ".sha256")


def write_file_atomic(target, data, mode, replace=False):
    with tempfile.TemporaryDirectory(dir=target.parent) as directory:
        stage = Path(directory) / "result"
        with stage.open("w", encoding="utf-8", newline="\n") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        stage.chmod(mode)
        if replace:
            os.replace(stage, target)
        else:
            os.link(stage, target)


def archive_command(args):
    expected = {canonical_name(name) for name in args.expect_db}
    with args.archive.open("rb") as stream:
        initial = os.fstat(stream.fileno())
        actual = checksum(stream)
        manifest = manifest_path(args.archive)
        if args.command == "verify":
            recorded = manifest.read_text(encoding="utf-8").strip()
            if not re.fullmatch(r"[0-9a-f]{64}", recorded) or not hmac.compare_digest(recorded, actual):
                raise BackupError("archive SHA-256 digest does not match its manifest")
        stream.seek(0)
        count = check_archive(stream, expected)
        final = args.archive.stat()
        if (initial.st_dev, initial.st_ino, initial.st_size, initial.st_mtime_ns) != (
            final.st_dev, final.st_ino, final.st_size, final.st_mtime_ns
        ):
            raise BackupError("archive changed during verification")
    if args.command == "seal":
        write_file_atomic(manifest, actual + "\n", 0o600)
    return f"SHA-256 and isolated SQLite integrity checks passed for {count} databases"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    stage = commands.add_parser("snapshot", help="stage a live SQLite database using the SQLite backup API")
    stage.add_argument("source", type=Path)
    stage.add_argument("target", type=Path)
    for subcommand in ("seal", "verify"):
        archive_parser = commands.add_parser(subcommand)
        archive_parser.add_argument("archive", type=Path)
        archive_parser.add_argument("--expect-db", action="append", required=True,
                                    help="required archive member, repeat for each SQLite database")
        if subcommand == "verify":
            archive_parser.add_argument("--report", type=Path,
                                        help="optional sanitized dashboard status JSON")
    args = parser.parse_args()
    if getattr(args, "report", None) and args.report.resolve() in {
        args.archive.resolve(), manifest_path(args.archive).resolve()
    }:
        parser.error("--report must point to a separate file")
    ok = False
    try:
        if args.command == "snapshot":
            snapshot(args.source, args.target)
            details = "Standalone SQLite snapshot passed integrity_check"
        else:
            details = archive_command(args)
        ok = True
    except BackupError as error:
        details = str(error)
    except (OSError, ValueError, EOFError, sqlite3.Error, tarfile.TarError, zlib.error) as error:
        details = f"Backup operation failed ({type(error).__name__})"
    if getattr(args, "report", None):
        report = {
            "verifiedAt": datetime.now(timezone.utc).isoformat(),
            "ok": ok,
            "archive": args.archive.name,
            "details": details,
        }
        try:
            write_file_atomic(args.report, json.dumps(report) + "\n", 0o644, replace=True)
        except OSError as error:
            print(f"Could not publish verification status ({type(error).__name__})", file=sys.stderr)
            return 1
    print(details, file=sys.stdout if ok else sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
