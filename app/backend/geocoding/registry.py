"""Adapt authorized PostgreSQL civic lookup and equality without another registry."""
from dataclasses import asdict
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
