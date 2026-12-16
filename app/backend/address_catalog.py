"""Read the local ANNCSU catalogue through its restricted database functions.

AddressCatalog opens a bounded read-only transaction for each operation. It owns
no query cache, persistence, geocoder, or shared connection across requests.
"""
import psycopg

from .http import Failure


class AddressCatalog:
    """Keep SQL and database failure translation behind a narrow read interface."""

    def __init__(self, dsn):
        """Retain the dedicated reader DSN privately without opening a connection."""
        self._dsn = dsn

    def suggest(self, query, street_id=None, snapshot_id=None,
                allow_approximate_coordinates=False, input_revision=None):
        """Return ranked source suggestions and their pinned snapshot identity."""
        return self._read('SELECT address_catalog.suggest(%s,%s,%s,%s,%s)',
                          (query, street_id, snapshot_id, allow_approximate_coordinates, input_revision))

    def address(self, street_id, snapshot_id, civic=None,
                allow_approximate_coordinates=False, input_revision=None):
        """Compose a catalogued or free civic, preserving the caller's revision."""
        result = self._read('SELECT address_catalog.address(%s,%s,%s,%s)',
                            (street_id, civic, snapshot_id, allow_approximate_coordinates))
        return {**result, 'input_revision': input_revision}

    def map_point(self, street_id, snapshot_id, civic=None,
                  allow_approximate_coordinates=False, input_revision=None):
        """Resolve one pinned address and its explicit map projection without changing source fields."""
        result = self._read('SELECT address_catalog.map_address(%s,%s,%s,%s)',
                            (street_id, civic, snapshot_id, allow_approximate_coordinates))
        return {**result, 'input_revision': input_revision}

    def _read(self, sql, parameters):
        """Bind fixed SQL with finite connect/query budgets and sanitize database failures."""
        try:
            with psycopg.connect(self._dsn, connect_timeout=3,
                                 application_name='egi_address_catalog') as connection:
                connection.read_only = True
                with connection.cursor() as cursor:
                    cursor.execute("SET LOCAL statement_timeout = '3s'; SET LOCAL jit = off")
                    cursor.execute(sql, parameters)
                    return cursor.fetchone()[0]
        except psycopg.Error as error:
            known = {
                'P0002': (404, 'street_not_found'),
                '40001': (409, 'snapshot_changed'),
                '22023': (422, 'invalid_request'),
                '55000': (503, 'catalogue_unavailable'),
                '57014': (503, 'catalogue_unavailable'),
            }.get(error.sqlstate)
            if known:
                raise Failure(*known) from None
            if isinstance(error, (psycopg.OperationalError, psycopg.InterfaceError)):
                raise Failure(503, 'catalogue_unavailable') from None
            # Unexpected SQL/internal faults reach the route's content-free 500 handler.
            raise
