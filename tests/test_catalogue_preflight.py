"""Exercise fail-closed metadata comparisons without opening database connections."""

from pathlib import Path
import subprocess
import tempfile
import unittest

from app.backend.db.catalogue import BASELINE, COLUMNS, EXECUTIONS, Unavailable, require_baseline
from checks.catalogue_preflight import ADAPTER, SHARED, compare, pinned


class AttestationTests(unittest.TestCase):
    """Reject result drift even if the SQL statement itself succeeded."""

    def test_exact_row(self):
        """Only accept the declared ordered text fields and exact tuple."""
        require_baseline(COLUMNS, [BASELINE])
        for rows in ([], [BASELINE, BASELINE], [BASELINE[:2]], [BASELINE + ("extra",)],
                     [("other", *BASELINE[1:])], [(BASELINE[0], "015", BASELINE[2])],
                     [(*BASELINE[:2], "different")]):
            with self.subTest(rows=rows), self.assertRaises(Unavailable):
                require_baseline(COLUMNS, rows)

    def test_only_020(self):
        """Refuse each previously deployed registry even when its attestation shape is correct."""
        self.assertEqual(BASELINE, ("egi_catalogue", "020_retained_decisions",
                                    "4d472cb80eb825efc35ae5030dea3bd6b4de8e5c"))
        for change, change_id in (
            ("014_adapter_baseline", "6cb9cee01d76ee50eef7bd652f1a796a69cbf3b6"),
            ("015_recovery_attestation", "9826cd93100baf9eb43b7cbc0e5559cb6c0e49eb"),
            ("016_visitor_contributions", "1d3502181654b935a7c12d9d74713369f36e1748"),
            ("017_review_fixes", "ad9ae9e16250894b8fe54c94eefd75ec04107a27"),
            ("018_editorial_safeguards", "d047d404b86bc34dc0c9aaa15a6657201a48bea5"),
            ("019_editorial_lineage", "f0675aac175556a72c318a6de4999ab9df89b8af"),
        ):
            with self.subTest(change=change), self.assertRaises(Unavailable):
                require_baseline(COLUMNS, [("egi_catalogue", change, change_id)])

    def test_grants(self):
        """Keep tracking, editorial decisions and operational work on separate profiles."""
        self.assertEqual({name: len(grants) for name, grants in EXECUTIONS.items()}, {
            "session_broker": 7, "app_editor": 115, "map_reader": 18,
            "intake": 6, "ai_worker": 6, "transport_reader": 4,
        })
        visitor = {"intake": {"visitor_policy", "visitor_status", "visitor_submit"},
                   "app_editor": {"visitor_policy", "visitor_configure", "visitor_route",
                                  "visitor_evidence", "visitor_admit"}}
        for role, grants in EXECUTIONS.items():
            self.assertEqual({name for name in grants if name.startswith("visitor_")}, visitor.get(role, set()))
            self.assertEqual(grants & {"report_prepare", "preparation_rename"},
                             {"report_prepare", "preparation_rename"} if role == "app_editor" else set())
            self.assertTrue(grants.isdisjoint({"registry_export", "registry_ack", "restore_close", "restore_open"}))

    def test_columns(self):
        """Reject wrong labels, order or wire types even for equal Python values."""
        for cols in (COLUMNS[::-1], COLUMNS[:-1], (("project", 1043), *COLUMNS[1:])):
            with self.subTest(cols=cols), self.assertRaises(Unavailable):
                require_baseline(cols, [BASELINE])


class ServiceTests(unittest.TestCase):
    """Prevent accidental connections through unrelated libpq configurations."""

    def test_only_app_profiles(self):
        """Refuse foreign profiles and extra libpq parameters before connecting."""
        env = {"PGSERVICEFILE": str(ADAPTER / "services.conf")}
        for profile in EXECUTIONS:
            self.assertEqual(SHARED.service(profile, env), f"service={profile}")
        for profile in ("maintenance", "importer", "map_reader dbname=other"):
            with self.subTest(profile=profile), self.assertRaises(Unavailable):
                SHARED.service(profile, env)

    def test_wrong_service_file_or_overrides(self):
        """Fail closed on missing files, other targets and ambient options."""
        path = str(ADAPTER / "services.conf")
        for env in ({}, {"PGSERVICEFILE": "/other"}, {"PGSERVICEFILE": path, "PGHOST": "other"},
                    {"PGSERVICEFILE": path, "PGOPTIONS": "extra"}):
            with self.subTest(keys=tuple(env)), self.assertRaises(Unavailable):
                SHARED.service("map_reader", env)


class SourcePinTests(unittest.TestCase):
    """Distinguish a pinned commit from checkout state and unapproved object references."""

    def test_read_exact_blob(self):
        """Read a reviewed object after advancement, detachment, local edits and replacement."""
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)

            def git(*args):
                """Use synthetic commits only inside the private temporary repository."""
                return subprocess.check_output(
                    ["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                     "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", *args],
                    cwd=root, text=True,
                ).strip()

            git("init", "--quiet", "-b", "fixture")
            file = root / "inventory.json"
            file.write_text("reviewed")
            git("add", file.name)
            git("commit", "-qm", "test: create fixture")
            approved = git("rev-parse", "HEAD")
            tree = git("rev-parse", "HEAD^{tree}")
            blob = git("rev-parse", "HEAD:" + file.name)
            file.write_text("advanced")
            git("commit", "-qam", "test: advance fixture")
            self.assertEqual(pinned(root, approved, file.name), "reviewed")
            git("switch", "--quiet", "--detach")
            git("replace", approved, "HEAD")
            file.write_text("edited")
            self.assertEqual(pinned(root, approved, file.name), "reviewed")
            for ref in ("fixture", "HEAD", approved[:9], "0" * 40, tree, blob):
                with self.subTest(ref=ref), self.assertRaises(ValueError):
                    pinned(root, ref, file.name)
            with self.assertRaises(ValueError):
                pinned(root, approved, "absent")


class ContractComparisonTests(unittest.TestCase):
    """Require every grant, denial and SQL shape to match the provider."""

    def setUp(self):
        """Use two synthetic entries with disjoint execute permissions."""
        self.expected = {
            "list_items": ("amount integer DEFAULT 1", "SETOF jsonb", {"map_reader"}),
            "edit_item": ("item uuid", "void", {"app_editor"}),
        }
        self.rows = [
            ("list_items", "amount integer DEFAULT 1", "SETOF jsonb", True),
            ("edit_item", "item uuid", "void", False),
        ]

    def test_exact_privileges(self):
        """Count allowed calls only after checking forbidden calls as well."""
        self.assertEqual(compare(self.expected, "map_reader", reversed(self.rows)), 1)
        with self.assertRaises(ValueError):
            compare(self.expected, "app_editor", self.rows)

    def test_missing_extra_or_overloaded(self):
        """A missing entry, new name or unexpected overload breaks the pinned comparison."""
        for rows in (self.rows[:1], self.rows + [("other", "", "text", False)],
                     self.rows + [("edit_item", "id integer", "void", False)]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                compare(self.expected, "map_reader", rows)

    def test_changed_signature_or_grant(self):
        """Identify changes that cannot be detected from routine names or counts alone."""
        for index, field, value in ((0, 1, "amount integer DEFAULT 2"), (0, 2, "jsonb"),
                                    (0, 3, False), (1, 3, True)):
            rows = [list(row) for row in self.rows]
            rows[index][field] = value
            with self.subTest(change=value), self.assertRaises(ValueError):
                compare(self.expected, "map_reader", rows)
