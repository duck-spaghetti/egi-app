"""Read the public catalogue without sharing editorial identity or current selection."""

from contextlib import contextmanager
from dataclasses import dataclass
from itertools import batched
from uuid import UUID

from psycopg.types.json import Jsonb

from ...db.catalogue import Target
from ...exceptions import DirectoryUnavailable
from .exceptions import DirectoryError


@dataclass(frozen=True)
class PublicCatalogue:
    """Resolve an explicit public catalogue in each visitor request."""

    target: Target

    def catalogues(self):
        """Return only active published choices, including empty and unscoped ones."""
        with self.target.transaction("map_reader", "catalogues", snapshot=True) as db:
            return [row for row, in db.execute("SELECT * FROM api.catalogues()")]

    def summaries(self):
        """Count each public release in the same snapshot as its identifying title."""
        with self.target.transaction("map_reader", "catalogues", "catalogue_header",
                                     "catalogue_snapshot", snapshot=True) as db:
            rows = db.execute("""
                SELECT c, (api.catalogue_header(api.catalogue_snapshot((c->>'catalogue_id')::uuid))
                           ->>'count')::bigint
                FROM api.catalogues() c
            """)
            return [dict(row, count=count) for row, count in rows]

    def areas(self):
        """Keep the wizard independent of territory defaults and private selections."""
        return [dict(id=row["catalogue_id"], catalogue_id=row["catalogue_id"], slug=row["slug"],
                     name=row["title"], territories=row["territories"], version=row["release_id"])
                for row in self.catalogues()]

    @contextmanager
    def selection(self, identifier, language="it", *, territory=None, release=None):
        """Own one transaction for selection, all pages, details and supplements."""
        if not identifier:
            raise DirectoryError(422)
        with self.target.transaction("map_reader", "catalogue_snapshot", "catalogue_rows",
                                     "catalogue_detail", "catalogue_header", snapshot=True) as db:
            snapshot = db.execute("""
                SELECT api.catalogue_snapshot(%s,'public',%s,NULL,%s,%s)
            """, (identifier, release, territory, language)).fetchone()[0]
            yield Selection(db, snapshot)

    def sequence(self, identifier: UUID):
        """Check release and policy changes without transferring a snapshot as authority."""
        with self.target.transaction("map_reader", "public_sequence", snapshot=True) as db:
            return db.execute("SELECT api.public_sequence(%s)", (identifier,)).fetchone()[0]

    def choice(self, identifier: UUID, territory=None):
        """Disallow guessing, arbitrary defaults and private preview choices."""
        for row in self.catalogues():
            if row["catalogue_id"] == str(identifier):
                if territory and not any(area["territory_id"] == str(territory) for area in row["territories"]):
                    raise DirectoryError(404)
                return row
        raise DirectoryError(404)


@dataclass(frozen=True)
class Selection:
    """Hold transaction-local public authority. Never send the SQL token to the browser."""

    db: object
    context: dict

    @property
    def identity(self):
        """Expose only the publication identity and policy sequence."""
        fields = ("catalogue_id", "release_id", "public_sequence", "policy_version", "language", "territory_id")
        return {key: self.context[key] for key in fields}

    def header(self, filters=None):
        """Discard the snapshot token embedded by the SQL header."""
        row = self.db.execute("SELECT api.catalogue_header(%s,%s)",
                              (Jsonb(self.context), Jsonb(filters or {}))).fetchone()[0]
        return {key: row[key] for key in ("count", "sites", "located", "digest")}

    def rows(self, filters=None, *, limit=None, detail=True):
        """Check page completeness against the same snapshot, including a zero-result read."""
        head = self.header(filters)
        total = head["count"] if limit is None else min(head["count"], limit)
        entries = []
        ctx = Jsonb(self.context)
        params = Jsonb(filters or {})
        while len(entries) < total:
            size = min(500, total - len(entries))
            if detail:
                cursor = self.db.execute("""
                    SELECT api.catalogue_detail(%s,(row->>'id')::uuid,(row->>'version')::uuid,%s)
                    FROM api.catalogue_rows(%s,%s,%s,%s,'map') WITH ORDINALITY AS page(row,n)
                    ORDER BY n
                """, (ctx, params, ctx, params, size, len(entries)))
            else:
                cursor = self.db.execute("SELECT * FROM api.catalogue_rows(%s,%s,%s,%s,'map')",
                                         (ctx, params, size, len(entries)))
            page = [row for row, in cursor]
            if len(page) != size:
                raise DirectoryUnavailable()
            entries.extend(page)
        if len({row["id"] for row in entries}) != total:
            raise DirectoryUnavailable()
        return entries

    def detail(self, listing, version=None):
        """Resolve aliases while enforcing a supplied listing version under current restrictions."""
        return self.db.execute("SELECT api.catalogue_detail(%s,%s,%s)",
                               (Jsonb(self.context), listing, version)).fetchone()[0]

    def supplements(self, ids):
        """Keep linked contacts and providers within the same selection in bounded chunks."""
        return [row for chunk in batched(ids, 100) for row, in self.db.execute(
            "SELECT * FROM api.catalogue_supplements(%s,%s::uuid[])", (Jsonb(self.context), list(chunk)))]

    def export(self, triples):
        """Fail the whole export if any selected listing or binding is stale or no longer visible."""
        for chunk in batched(triples, 500):
            page = self.db.execute("SELECT * FROM api.catalogue_export(%s,%s)",
                                   (Jsonb(self.context), Jsonb(chunk))).fetchall()
            if len(page) != len(chunk):
                raise DirectoryUnavailable()
            for row, in page:
                yield row

    def facets(self, filters=None):
        """Count distinct services using the same binding-qualified filters."""
        return self.db.execute("SELECT api.catalogue_facets(%s,%s)",
                               (Jsonb(self.context), Jsonb(filters or {}))).fetchone()[0]

    def hsds(self, kind, page_size=500):
        """Read a complete public relationship type without changing transaction or release."""
        if not 1 <= page_size <= 500:
            raise DirectoryError(422)
        offset = 0
        while True:
            page = self.db.execute("SELECT * FROM api.hsds_rows(%s,%s,%s,%s)",
                                   (Jsonb(self.context), kind, page_size, offset)).fetchall()
            for item, in page:
                yield item
            if len(page) < page_size:
                break
            offset += len(page)
