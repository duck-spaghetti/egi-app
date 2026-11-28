"""Adapt authorized PostgreSQL civic lookup and equality without another registry."""
from dataclasses import asdict
import asyncio
from psycopg.types.json import Jsonb


class ConnectedRegistry:
    """Use the caller's verified transaction for retained, non-network M2 resolution."""

    def __init__(self, connection):
        """Accept an already authorized editorial connection."""
        self.connection = connection

    async def lookup(self, address):
        """Read unique/ambiguous verification using the existing editorial contract."""
        return self.connection.execute('SELECT editorial.lookup_civic(%s,%s,%s) AS result',
            (address.country, address.municipality, address.line1)).fetchone()['result']

    async def match(self, address, candidates):
        """Use the DB's actual civic key for the final provider-address comparison."""
        rows = self.connection.execute('''SELECT id FROM jsonb_to_recordset(%s) AS
            c(id text,country text,municipality text,line1 text)
            WHERE upper(c.country)=%s AND editorial.civic_key(c.municipality,c.line1)
                =editorial.civic_key(%s,%s)''',
            (Jsonb([asdict(c) for c in candidates]), address.country,
             address.municipality, address.line1)).fetchall()
        ids = {row['id'] for row in rows}
        return [c for c in candidates if c.id in ids]


class EditorialRegistry:
    """Open short, freshly authorized transactions around registry observations."""

    def __init__(self, desk, session_digest):
        """Bind a verified identity without retaining a connection across HTTP waits."""
        self.desk, self.session_digest = desk, session_digest

    async def lookup(self, address):
        """Run the existing editorial lookup off the event loop."""
        return await asyncio.to_thread(self._lookup, address)

    def _lookup(self, address):
        """Close the editorial transaction before returning its observation."""
        with self.desk.acting(self.session_digest) as (connection, _):
            return connection.execute('SELECT editorial.lookup_civic(%s,%s,%s) AS result',
                (address.country, address.municipality, address.line1)).fetchone()['result']

    async def match(self, address, candidates):
        """Compare candidate keys with the same database identity authority."""
        return await asyncio.to_thread(self._match, address, candidates)

    def _match(self, address, candidates):
        """Reauthorize before the short comparison transaction."""
        with self.desk.acting(self.session_digest) as (connection, _):
            return asyncio.run(ConnectedRegistry(connection).match(address, candidates))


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
        equal = self.connection.execute('''SELECT editorial.civic_key(%s,%s)
            =editorial.civic_key(%s,%s) AS equal''',
            (parts[3], parts[1] + ' ' + parts[2], address.municipality, address.line1)).fetchone()['equal']
        if not equal:
            raise PermissionError('assigned_address_mismatch')
        found = self.connection.execute('SELECT preparation.school_civic(%s,%s,%s,%s) AS result',
            (self.row_id, self.start_byte, self.end_byte, self.literal)).fetchone()['result']
        return {'status': 'missing', 'points': []} if found['status'] == 'manual' else found
