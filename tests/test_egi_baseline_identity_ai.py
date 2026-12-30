"""Exercise the selected producer once. The historical regression runs in its original checkout."""

from checks import catalogue_adapter_native, catalogue_handoff


def load_tests(loader, tests, pattern):
    """Include the coordinated handoff and all native identity and AI cases."""
    tests.addTests(loader.loadTestsFromModule(catalogue_adapter_native))
    tests.addTests(loader.loadTestsFromModule(catalogue_handoff))
    return tests
