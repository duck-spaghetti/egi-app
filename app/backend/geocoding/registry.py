"""Adapt authorized PostgreSQL civic lookup and equality without another registry."""
from dataclasses import asdict
from contextlib import contextmanager
import asyncio
from threading import Event, Lock
import time
import psycopg
from psycopg.types.json import Jsonb
from psycopg.rows import dict_row


LOOKUP = 'SELECT editorial.lookup_civic(%s,%s,%s) AS result'
MATCH = """SELECT id FROM jsonb_to_recordset(%s) AS
    c(id text,country text,municipality text,line1 text)
    WHERE upper(c.country)=%s AND editorial.civic_key(c.municipality,c.line1)
        =editorial.civic_key(%s,%s)"""


@contextmanager
def registry_errors():
    """Translate operational failures without weakening database permission denials."""
    try:
        yield
    except psycopg.errors.QueryCanceled:
        raise TimeoutError('Registry deadline exceeded') from None
    except psycopg.OperationalError:
        raise OSError('Registry unavailable') from None


class ConnectedRegistry:
    """Use the caller's verified transaction for retained, non-network M2 resolution."""

    lookup_query = LOOKUP

    def __init__(self, connection):
        """Accept an already authorized editorial connection."""
        self.connection = connection
        self.deadline = time.monotonic() + 20

    def set_deadline(self, deadline):
        """Share the resolution deadline with blocking SQL execution."""
        self.deadline = deadline

    def _timeout(self):
        """Bound a synchronous query even though its caller owns the transaction."""
        milliseconds = min(8000, int((self.deadline - time.monotonic()) * 1000))
        if milliseconds <= 0:
            raise TimeoutError('Registry deadline exceeded')
        with registry_errors():
            self.connection.execute("SELECT set_config('statement_timeout',%s,true)", (str(milliseconds),))

    async def lookup(self, address):
        """Read unique/ambiguous verification using the existing editorial contract."""
        self._timeout()
        with registry_errors(), self.connection.cursor(row_factory=dict_row) as cursor:
            return cursor.execute(self.lookup_query,
                (address.country, address.municipality, address.line1)).fetchone()['result']

    async def match(self, address, candidates):
        """Use the DB's actual civic key for the final provider-address comparison."""
        self._timeout()
        with registry_errors(), self.connection.cursor(row_factory=dict_row) as cursor:
            rows = cursor.execute(MATCH, (Jsonb([asdict(c) for c in candidates]), address.country,
                                         address.municipality, address.line1)).fetchall()
        ids = {row['id'] for row in rows}
        return [c for c in candidates if c.id in ids]


class EditorialRegistry:
    """Use cancellable, short, freshly authorized asynchronous DB transactions."""

    def __init__(self, desk, session_digest):
        """Bind the existing editorial login and verified identity."""
        self.dsn, self.session_digest = desk.dsn, session_digest
        self.deadline = time.monotonic() + 20

    def set_deadline(self, deadline):
        """Bound connection setup and every query by the resolution's remaining time."""
        self.deadline = deadline

    async def _query(self, sql, params):
        """Cancel underlying PostgreSQL work on timeout and close its transaction."""
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError('Registry deadline exceeded')
        with registry_errors():
            async with await psycopg.AsyncConnection.connect(self.dsn, row_factory=dict_row,
                    connect_timeout=max(1, min(5, int(remaining)))) as connection:
                milliseconds = max(1, min(8000, int((self.deadline - time.monotonic()) * 1000)))
                await connection.execute("SELECT set_config('statement_timeout',%s,true)", (str(milliseconds),))
                await connection.execute('SELECT access.verify_session(%s)', (self.session_digest,))
                cursor = await connection.execute(sql, params)
                return await cursor.fetchall()

    async def lookup(self, address):
        """Read only after database session verification in the same transaction."""
        rows = await self._query(LOOKUP, (address.country, address.municipality, address.line1))
        return rows[0]['result']

    async def match(self, address, candidates):
        """Use the single authoritative comparison query under fresh authorization."""
        rows = await self._query(MATCH, (Jsonb([asdict(c) for c in candidates]), address.country,
                                         address.municipality, address.line1))
        ids = {row['id'] for row in rows}
        return [c for c in candidates if c.id in ids]


class CatalogueRegistry(EditorialRegistry):
    """Retain actual civic proof references under a bound library item's read access."""

    def __init__(self, desk, session_digest, preparation_id, item_id):
        """Reuse the verified editorial identity and cancellable query lifecycle."""
        super().__init__(desk, session_digest)
        self.preparation_id, self.item_id = preparation_id, item_id

    async def lookup(self, address):
        """Read points and immutable verification references in the same DB snapshot."""
        rows = await self._query('SELECT editorial.geographic_civic_evidence(%s,%s,%s,%s,%s) AS result',
            (self.preparation_id, self.item_id, address.country, address.municipality, address.line1))
        return rows[0]['result']


class TransactionRegistry(CatalogueRegistry):
    """Use B's verified local transaction without creating an editorial login.

    Blocking psycopg work runs outside the event loop. Cancellation reaches the
    active connection and waits for its transaction to close before returning.
    The shared deadline bounds SQL as well as the surrounding resolution.
    """

    def __init__(self, transactions, preparation_id, item_id):
        """Bind the exact item and the caller's per-operation session verification."""
        self.transactions = transactions
        self.preparation_id, self.item_id = preparation_id, item_id
        self.deadline = time.monotonic() + 20

    async def _query(self, sql, params):
        """Run one short verified transaction and cancel its SQL on abandonment."""
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError('Registry deadline exceeded')
        cancelled, guard, active = Event(), Lock(), []

        def query():
            """Publish the connection only during its verified transaction lifetime."""
            with registry_errors(), self.transactions() as connection:
                with guard:
                    active.append(connection)
                try:
                    milliseconds = min(8000,int((self.deadline-time.monotonic())*1000))
                    if cancelled.is_set() or milliseconds <= 0:
                        raise TimeoutError('Registry deadline exceeded')
                    connection.execute("SELECT set_config('statement_timeout',%s,true)",(str(milliseconds),))
                    with connection.cursor(row_factory=dict_row) as cursor:
                        return cursor.execute(sql,params).fetchall()
                finally:
                    with guard:
                        active.clear()

        def cancel():
            """Signal this operation's connection without touching any other session."""
            cancelled.set()
            with guard:
                connection = active[0] if active else None
            if connection is not None:
                try:
                    connection.cancel_safe(timeout=1)
                except psycopg.Error:
                    pass  # The worker may already have closed this exact connection.

        task = asyncio.create_task(asyncio.to_thread(query))
        try:
            return await asyncio.wait_for(asyncio.shield(task),remaining)
        except (asyncio.CancelledError,TimeoutError):
            await asyncio.to_thread(cancel)
            try:
                await asyncio.shield(task)
            except Exception:
                pass  # Preserve timeout/cancellation after transaction rollback.
            raise

    async def match(self, address, candidates):
        """Compare only through A's item-scoped helper, without private civic-key grants."""
        rows = await self._query('SELECT editorial.match_geographic_candidates(%s,%s,%s,%s,%s,%s) AS result',
            (self.preparation_id,self.item_id,address.country,address.municipality,address.line1,
             Jsonb([asdict(candidate) for candidate in candidates])))
        ids = set(rows[0]['result'])
        return [candidate for candidate in candidates if candidate.id in ids]


class AssignedRegistry(ConnectedRegistry):
    """Use only M4's assigned-row, exact-original-address worker operation."""

    def __init__(self, connection, row_id, start_byte, end_byte, literal):
        """Bind immutable evidence within the worker's active claim transaction."""
        super().__init__(connection)
        self.row_id, self.start_byte, self.end_byte, self.literal = row_id, start_byte, end_byte, literal

    async def lookup(self, address):
        """Reject mismatched request components before calling the scoped lookup."""
        import re
        parts = re.fullmatch(r'(.+?)[ ,]+([0-9]+(?:/?[a-zA-Z])?)[ ,]+([\w \'-]+)', self.literal)
        if not parts or address.country != 'IT':
            return {'status': 'missing', 'points': []}
        # The worker cannot execute civic_key. It may only ask about the exact
        # literal components bound here; the privileged M4 function owns identity.
        def literal_form(value):
            """Allow case/space presentation changes, never another source address."""
            return ' '.join(value.split()).casefold()
        equal = (literal_form(parts[3]) == literal_form(address.municipality)
                 and literal_form(parts[1] + ' ' + parts[2]) == literal_form(address.line1))
        if not equal:
            raise PermissionError('assigned_address_mismatch')
        self._timeout()
        with registry_errors(), self.connection.cursor(row_factory=dict_row) as cursor:
            found = cursor.execute('SELECT preparation.school_civic(%s,%s,%s,%s) AS result',
                (self.row_id, self.start_byte, self.end_byte, self.literal)).fetchone()['result']
        return {'status': 'missing', 'points': []} if found['status'] == 'manual' else found

    async def match(self, address, candidates):
        """Workers have no generic candidate-key comparison grant or live provider path."""
        return []
