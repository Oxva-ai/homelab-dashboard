"""Start selected services from a verified SQLite backup without network access."""

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import time
import uuid

from backup_appdata import ARCHIVE_NAME
from backup_integrity import checksum, manifest_path, write_file_atomic


APPLICATIONS = (
    ("homepage", "AppData/dashboard-app/state/controlplane.db", "/data/state", 3000, "/api/health"),
    ("uptime-kuma", "AppData/uptime-kuma/data/kuma.db", "/app/data", 3001, "/"),
)


def docker(*args):
    return subprocess.run(
        ["docker", *args], capture_output=True, text=True, check=True, timeout=20
    ).stdout.strip()


def exercise(archive, directory, application):
    service, member, mount, port, endpoint = application
    state = directory / service
    state.mkdir()
    info = archive.getmember(member)
    if not info.isreg():
        raise ValueError("Expected a regular SQLite archive member")
    with archive.extractfile(info) as source, (state / Path(member).name).open("wb") as target:
        shutil.copyfileobj(source, target)
    image = docker("inspect", "--format", "{{.Image}}", service)
    name = f"restore-{service}-{uuid.uuid4().hex[:12]}"
    url = f"http://127.0.0.1:{port}{endpoint}"
    try:
        docker(
            "run", "--detach", "--pull", "never", "--name", name, "--network", "none",
            "--memory", "256m", "--cpus", "1", "--pids-limit", "128",
            "--security-opt", "no-new-privileges", "--volume", f"{state}:{mount}", image,
        )
        for _ in range(20):
            try:
                docker(
                    "exec", name, "node", "-e",
                    "fetch(process.argv[1],{signal:AbortSignal.timeout(1000)})"
                    ".then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))", url,
                )
                return True
            except subprocess.CalledProcessError:
                time.sleep(1)
        return False
    finally:
        subprocess.run(
            ["docker", "rm", "--force", name], stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, check=False, timeout=20,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backup-root", type=Path, default=Path("/mnt/backups"))
    parser.add_argument("--state", type=Path, default=Path("/srv/appdata/dashboard-app/state"))
    args = parser.parse_args()
    os.umask(0o077)
    results = {}
    name = None
    try:
        latest = json.loads((args.state / "backup-verify.json").read_text())
        name = latest.get("archive")
        if not latest.get("ok") or not isinstance(name, str) or not ARCHIVE_NAME.fullmatch(name):
            raise ValueError("Latest backup is unavailable")
        path = args.backup_root / name
        with path.open("rb") as raw, tempfile.TemporaryDirectory(prefix="restore-rehearsal-") as staging:
            if checksum(raw) != manifest_path(path).read_text().strip():
                raise ValueError("Archive checksum mismatch")
            raw.seek(0)
            with tarfile.open(fileobj=raw, mode="r:gz") as archive:
                for application in APPLICATIONS:
                    try:
                        results[application[0]] = exercise(archive, Path(staging), application)
                    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
                        results[application[0]] = False
    except (OSError, ValueError, tarfile.TarError):
        pass
    ok = len(results) == len(APPLICATIONS) and all(results.values())
    report = {"verifiedAt": datetime.now(timezone.utc).isoformat(), "ok": ok,
              "archive": name, "applications": results}
    write_file_atomic(args.state / "restore-verify.json", json.dumps(report) + "\n", 0o644, replace=True)
    print("Isolated restore rehearsal " + ("passed" if ok else "failed"))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
