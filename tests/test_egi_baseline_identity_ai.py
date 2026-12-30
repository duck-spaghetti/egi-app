"""APP-01 native checks and independent runs for both producer revisions."""

from checks import catalogue_adapter_native, catalogue_handoff


class CombinedHandoff(catalogue_handoff.HandoffTests):
    """Run the same audited restore on the exact combined six-module producer delivery."""

    producer_revision = catalogue_handoff.COMBINED


def load_tests(loader, tests, pattern):
    """Include the original IMP-01/03 regression and all native identity and AI cases."""
    tests.addTests(loader.loadTestsFromModule(catalogue_adapter_native))
    tests.addTests(loader.loadTestsFromModule(catalogue_handoff))
    return tests
