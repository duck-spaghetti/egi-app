"""Transactional access to the isolated Community schema."""
from contextlib import contextmanager
import psycopg


@contextmanager
def connection(write=False):
    """Serialize amendments across the shared preparation and release graph."""
    with psycopg.connect(connect_timeout=4) as db:
        if write:
            db.execute("SELECT pg_advisory_xact_lock(220022)")
        else:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        db.execute("SET LOCAL search_path=pg_catalog,community")
        yield db
