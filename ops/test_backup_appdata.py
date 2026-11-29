import json
from datetime import datetime
from pathlib import Path
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("backup_appdata.py")


class BackupAppDataTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.source = self.root / "AppData"
        self.source.mkdir()
        self.destination = self.root / "backups"
        self.destination.mkdir()
        self.report = self.root / "backup-verify.json"
        self.database = self.source / "Example Data"
        database = sqlite3.connect(self.database)
        self.addCleanup(database.close)
        database.execute("PRAGMA journal_mode=WAL")
        database.execute("PRAGMA wal_autocheckpoint=0")
        database.execute("CREATE TABLE entry (value TEXT)")
        database.execute("INSERT INTO entry VALUES ('WAL row')")
        database.commit()
        (self.source / "application").mkdir()
        (self.source / "application" / "settings.json").write_text("{}")
        (self.source / "application" / "logs").mkdir()
        (self.source / "application" / "logs" / "ignored").write_text("excluded")

    def run_backup(self, *args, expected=0):
        proc = subprocess.run(
            [sys.executable, "-B", str(SCRIPT), "--source", str(self.source),
             "--destination", str(self.destination), "--report", str(self.report), *args],
            check=False, capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, expected, proc.stderr)
        return json.loads(self.report.read_text())

    def test_preserves_prior_backup_and_restores_wal(self):
        archive_day = datetime.now().date().isoformat()
        prior = self.destination / f"appdata-{archive_day}.tar.gz"
        prior.write_bytes(b"previous")
        report = self.run_backup("--no-prune")
        self.assertTrue(report["ok"])
        self.assertEqual(prior.read_bytes(), b"previous")
        archive = self.destination / report["archive"]
        self.assertNotEqual(archive, prior)
        self.assertTrue(archive.with_name(archive.name + ".sha256").is_file())
        restore = self.root / "restore.sqlite"
        with tarfile.open(archive) as bundle:
            self.assertIn("AppData/application/settings.json", bundle.getnames())
            self.assertNotIn("AppData/application/logs/ignored", bundle.getnames())
            self.assertNotIn("AppData/Example Data-wal", bundle.getnames())
            with bundle.extractfile("AppData/Example Data") as entry:
                restore.write_bytes(entry.read())
            self.assertEqual(bundle.getmember("AppData/Example Data").uid, self.database.stat().st_uid)
        connection = sqlite3.connect(restore)
        self.addCleanup(connection.close)
        self.assertEqual(connection.execute("SELECT value FROM entry").fetchone(), ("WAL row",))

    def test_retention_keeps_legacy_and_seven_sealed_archives(self):
        legacy = self.destination / "appdata-2000-01-01.tar.gz"
        legacy.touch()
        for day in range(1, 8):
            path = self.destination / f"appdata-2020-01-{day:02}.tar.gz"
            path.touch()
            path.with_name(path.name + ".sha256").touch()
        self.run_backup()
        self.assertTrue(legacy.is_file())
        self.assertEqual(len(list(self.destination.glob("*.sha256"))), 7)

    def test_missing_mount_reports_failure_without_an_archive(self):
        report = self.run_backup("--require-mount", str(self.destination), expected=1)
        self.assertFalse(report["ok"])
        self.assertEqual(list(self.destination.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
