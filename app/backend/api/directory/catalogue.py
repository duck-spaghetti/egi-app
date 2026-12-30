"""Read the public catalogue without sharing editorial identity or current selection."""

from dataclasses import dataclass
from uuid import UUID

from ...db.catalogue import Target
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

    def choice(self, identifier: UUID):
        """Disallow guessing, arbitrary defaults and private preview choices."""
        for row in self.catalogues():
            if row["catalogue_id"] == str(identifier):
                return row
        raise DirectoryError(404)
