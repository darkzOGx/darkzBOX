"""Exercise the documented CLI and exports in a temporary checkout with no provider settings."""

import csv
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest


class OfflineTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.cli = self.root / "scraper"
        (self.cli / "app").mkdir(parents=True)
        for name in (
            "app/__init__.py", "app/database.py", "app/models.py", "app/config.py",
            "init_db.py", "create_tables.py", "darkZxOG_socialscraper.py",
            "export_leads.py", "export_tiktok_leads.py",
        ):
            shutil.copyfile(Path(__file__).parent / name, self.cli / name)
        self.path = self.root / "offline.db"
        self.url = "sqlite:///" + self.path.as_posix()
        (self.cli / ".env").write_text(f"DATABASE_URL={self.url}\n", encoding="utf-8")

    def run_cli(self, *args, stdin="", **overrides):
        allowed = ("PATH", "SYSTEMROOT", "APPDATA", "HOME", "TEMP", "TMP", "PYTHONPATH")
        env = {key: os.environ[key] for key in allowed if key in os.environ}
        env.update(PYTHONIOENCODING="utf-8", **overrides)
        return subprocess.run(
            [sys.executable, "-B", *args], cwd=self.root, env=env, input=stdin,
            capture_output=True, encoding="utf-8", timeout=20,
        )

    def test_setup_counts_and_exports_share_the_database(self):
        for name in ("init_db.py", "create_tables.py"):
            setup = self.run_cli(self.cli / name)
            self.assertEqual(setup.returncode, 0, setup.stderr)
            self.assertNotIn(self.url, setup.stdout + setup.stderr)
        connection = sqlite3.connect(self.path)
        try:
            with connection:
                connection.execute("INSERT INTO influencers(username,email) VALUES ('one','one@example.com')")
                connection.execute("INSERT INTO influencers(username,email) VALUES ('empty','  ')")
                connection.execute("INSERT INTO tiktok_influencers(username,email) VALUES ('two','two@example.com')")
                connection.execute("INSERT INTO blacklisted_accounts(username) VALUES ('excluded')")
        finally:
            connection.close()
        menu = self.run_cli(self.cli / "darkZxOG_socialscraper.py", stdin="5\n0\n")
        self.assertEqual(menu.returncode, 0, menu.stderr)
        self.assertRegex(menu.stdout, r"Total\s+Qualified\s+3\s+With email\s+2\s+Excluded\s+1")
        for prefix, expected in [("", "one@example.com"), ("tiktok_", "two@example.com")]:
            export = self.run_cli(self.cli / f"export_{prefix}leads.py")
            self.assertEqual(export.returncode, 0, export.stderr)
            path, = self.root.glob(f"{prefix}leads_export_*.csv")
            with path.open(encoding="utf-8", newline="") as stream:
                self.assertIn(expected, [row["email"] for row in csv.DictReader(stream)])
        settings = self.run_cli(
            "-c", "import sys; sys.path.insert(0, 'scraper'); from app.config import settings; print(settings.DATABASE_URL)",
            RAPIDAPI_KEY="offline",
        )
        self.assertEqual(settings.stdout.strip(), self.url, settings.stderr)

    @unittest.skipUnless(os.environ.get("TEST_REDIS_PORT"), "Requires disposable loopback Redis")
    def test_worker_transport(self):
        from unittest.mock import patch
        from uuid import uuid4
        from celery.contrib.testing.worker import start_worker

        redis = f"redis://127.0.0.1:{int(os.environ['TEST_REDIS_PORT'])}"
        with patch.dict(os.environ, DATABASE_URL=self.url, RAPIDAPI_KEY="", TIKTOK_RAPIDAPI_KEY="",
                        FIRECRAWL_API_KEY="", REDIS_URL=redis + "/8", CELERY_BROKER_URL=redis + "/9",
                        CELERY_RESULT_BACKEND=redis + "/10"):
            from app.pipeline import CELERY_APP
            import app.tiktok_pipeline

            self.assertEqual(CELERY_APP.conf.broker_url, redis + "/9")
            # Only consume a fresh, private queue. Never execute a provider task.
            with start_worker(CELERY_APP, pool="solo", perform_ping_check=False,
                              queues=["check_" + uuid4().hex], loglevel="ERROR") as worker:
                replies = CELERY_APP.control.ping(destination=[worker.hostname], timeout=5)
                self.assertTrue(any(item.get(worker.hostname, {}).get("ok") == "pong" for item in replies))

    def test_invalid_url_exits_unsuccessfully_without_disclosing_it(self):
        invalid = "invalid-private-value"
        result = self.run_cli(self.cli / "init_db.py", DATABASE_URL=invalid)
        self.assertEqual(result.returncode, 1)
        self.assertIn("initialization failed", result.stderr)
        self.assertNotIn(invalid, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
