# Operations & Backup Verification Tools

Standalone Python 3 utilities (standard library only, no third-party pip packages required) for verified AppData backups, isolated restore rehearsals, and hardlink auditing.

## Included Scripts

| Script | Purpose |
| :--- | :--- |
| `backup_appdata.py` | Discovers live SQLite databases (including WAL-mode databases without `.db` extensions), stages online snapshots using `sqlite3` backup APIs with original permissions, writes `.tar.gz` archives + `.sha256` manifests, verifies every member, and applies retention. |
| `backup_integrity.py` | Low-level tool with `snapshot`, `seal`, and `verify` subcommands for taking consistent SQLite snapshots, sealing `.tar.gz` archives with SHA-256 manifests, and verifying archive checksums + `PRAGMA integrity_check` without modifying live data. |
| `rehearse_restore.py` | Extracts key SQLite databases from the latest verified backup and boots disposable containers (`--network none`, `--memory 256m`, `--security-opt no-new-privileges`) to verify the restored services actually start and answer HTTP health checks. |
| `audit_media_links.py` | Audits hardlinks between your media library and download directories on Linux to catch duplicate copies consuming extra disk space. |

## Example Installation & Usage (Linux)

1. Copy the backup scripts into a root-owned directory (e.g. `/etc/homelab-backup/`):
   ```sh
   sudo install -d -m 0755 /etc/homelab-backup
   sudo install -m 0644 ops/backup_appdata.py ops/backup_integrity.py ops/rehearse_restore.py /etc/homelab-backup/
   ```
2. Run a manual test backup without pruning existing archives:
   ```sh
   sudo python3 -B /etc/homelab-backup/backup_appdata.py \
     --source /srv/appdata \
     --destination /mnt/backups \
     --require-mount /mnt/backups \
     --report /srv/appdata/dashboard-app/state/backup-verify.json \
     --no-prune
   ```
3. Run an isolated restore rehearsal against the latest verified archive:
   ```sh
   sudo python3 -B /etc/homelab-backup/rehearse_restore.py \
     --backup-root /mnt/backups \
     --state /srv/appdata/dashboard-app/state
   ```
4. Example `systemd` unit/drop-in templates are provided in `ops/systemd/`:
   - `config-backup-verified.conf.example`
   - `restore-rehearsal.service.example`
   - `restore-rehearsal.timer.example`

## Manual Snapshot, Seal & Verify Workflow

```sh
# 1. Take a consistent online snapshot of a live WAL-mode SQLite database
python3 ops/backup_integrity.py snapshot /path/to/live.db /tmp/staging/AppData/app/live.db

# 2. Seal a gzip tarball and write its adjacent .sha256 manifest
python3 ops/backup_integrity.py seal /mnt/backups/appdata-example.tar.gz \
  --expect-db AppData/app/live.db

# 3. Verify digest, gzip readability, and SQLite PRAGMA integrity_check
python3 ops/backup_integrity.py verify /mnt/backups/appdata-example.tar.gz \
  --expect-db AppData/app/live.db \
  --report /srv/appdata/dashboard-app/state/backup-verify.json
```

## Running Tests

```sh
# Archive integrity unit tests (cross-platform)
python3 -B ops/test_backup_integrity.py -v

# Full AppData backup workflow tests (Linux / POSIX due to file locks & uid checks)
python3 -B ops/test_backup_appdata.py -v
```
