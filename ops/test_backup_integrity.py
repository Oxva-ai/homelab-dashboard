import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("backup_integrity.py")
MEMBER = "AppData/dashboard-app/state/dashboard.db"


class BackupIntegrityTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name)
        self.live = self.path / "live.db"
        self.copy = self.path / "snapshot.db"
        self.archive = self.path / "appdata-test.tar.gz"
        self.report = self.path / "backup-verify.json"

    def run_tool(self, *args, expected=0):
        result = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)],
                                capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, expected, result.stderr)
        return result

    def create_archive(self, extra_member=None):
        live = sqlite3.connect(self.live)
        self.addCleanup(live.close)
        live.execute("PRAGMA journal_mode=WAL")
        live.execute("PRAGMA wal_autocheckpoint=0")
        live.execute("CREATE TABLE data (value TEXT)")
        live.execute("INSERT INTO data VALUES ('committed in WAL')")
        live.commit()
        self.assertGreater(self.live.with_name(self.live.name + "-wal").stat().st_size, 0)
        self.run_tool("snapshot", self.live, self.copy)
        with tarfile.open(self.archive, "w:gz") as archive:
            archive.add(self.copy, arcname=MEMBER)
            if extra_member:
                archive.add(self.copy, arcname=extra_member)

    def test_wal_commit_survives_isolated_restore(self):
        self.create_archive()
        restored = sqlite3.connect(self.copy)
        try:
            self.assertEqual(restored.execute("SELECT value FROM data").fetchone(),
                             ("committed in WAL",))
        finally:
            restored.close()
        self.run_tool("seal", self.archive, "--expect-db", MEMBER)
        self.run_tool("verify", self.archive, "--expect-db", MEMBER, "--report", self.report)
        self.assertTrue(json.loads(self.report.read_text())["ok"])

    def test_archive_tampering_records_failure(self):
        self.create_archive()
        self.run_tool("seal", self.archive, "--expect-db", MEMBER)
        with self.archive.open("ab") as stream:
            stream.write(b"tampered")
        failure = self.run_tool("verify", self.archive, "--expect-db", MEMBER,
                                "--report", self.report, expected=1)
        self.assertIn("SHA-256 digest", failure.stderr)
        self.assertFalse(json.loads(self.report.read_text())["ok"])

    def test_archive_cannot_seal_without_required_database(self):
        self.create_archive()
        self.run_tool("seal", self.archive, "--expect-db", "library.db", expected=1)
        self.assertFalse(self.archive.with_name(self.archive.name + ".sha256").exists())

    def test_archive_rejects_sidecars_and_traversal(self):
        for extra in (MEMBER + "-wal", "../escape"):
            with self.subTest(extra=extra), tempfile.TemporaryDirectory() as directory:
                self.archive = Path(directory) / "archive.tar.gz"
                if not self.copy.exists():
                    self.create_archive(extra)
                else:
                    with tarfile.open(self.archive, "w:gz") as archive:
                        archive.add(self.copy, arcname=MEMBER)
                        archive.add(self.copy, arcname=extra)
                self.run_tool("seal", self.archive, "--expect-db", MEMBER, expected=1)

    def test_existing_snapshot_is_not_replaced(self):
        self.create_archive()
        original = self.copy.read_bytes()
        self.run_tool("snapshot", self.live, self.copy, expected=1)
        self.assertEqual(self.copy.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
