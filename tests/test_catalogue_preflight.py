"""Exercise fail-closed metadata comparisons without opening database connections."""

import unittest

from app.backend.db.catalogue import BASELINE, COLUMNS, EXECUTIONS, Unavailable, require_baseline
from checks.catalogue_preflight import ADAPTER, SHARED, compare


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
