"""Summarize hardlinks and potential copies without reading media contents."""

import argparse
from collections import defaultdict
import json
import os
from pathlib import Path
import stat


MEDIA_EXTENSIONS = {".avi", ".m2ts", ".m4v", ".mkv", ".mov", ".mp4", ".mpeg", ".mpg", ".ts", ".webm"}


def inventory(root):
    files = defaultdict(list)
    vanished = 0

    def raise_error(error):
        raise error

    for directory, _, names in os.walk(root, onerror=raise_error, followlinks=False):
        for name in names:
            if Path(name).suffix.lower() not in MEDIA_EXTENSIONS:
                continue
            path = Path(directory) / name
            try:
                metadata = path.lstat()
            except FileNotFoundError:
                vanished += 1
                continue
            if stat.S_ISREG(metadata.st_mode):
                files[(metadata.st_dev, metadata.st_ino)].append((name.casefold(), metadata.st_size))
    return files, vanished


def run(root):
    library = root / "media"
    downloads = root / "torrents"
    if not library.is_dir() or not downloads.is_dir() or library.is_symlink() or downloads.is_symlink():
        raise ValueError("Both media and torrents must be regular directories")
    if library.stat().st_dev != downloads.stat().st_dev:
        raise ValueError("Media and downloads are on different filesystems")
    media, media_vanished = inventory(library)
    torrent, torrent_vanished = inventory(downloads)
    linked = media.keys() & torrent.keys()
    unmatched = torrent.keys() - media.keys()
    names_in_library = {entry for entries in media.values() for entry in entries}
    copy_candidates = [
        inode for inode in unmatched if any(entry in names_in_library for entry in torrent[inode])
    ]
    return {
        "libraryFiles": sum(map(len, media.values())),
        "downloadFiles": sum(map(len, torrent.values())),
        "sharedMediaInodes": len(linked),
        "sharedMediaBytes": sum(media[inode][0][1] for inode in linked),
        "unmatchedDownloadInodes": len(unmatched),
        "unmatchedDownloadBytes": sum(torrent[inode][0][1] for inode in unmatched),
        "sameNameAndSizeCopyCandidates": len(copy_candidates),
        "filesVanishedDuringScan": media_vanished + torrent_vanished,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("/srv/media/data"))
    args = parser.parse_args()
    print(json.dumps(run(args.root), indent=2))
