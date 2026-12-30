"""Submit simple new-service reports to a catalogue's private Segnalazioni intake."""

from dataclasses import dataclass
from uuid import UUID

from psycopg.types.json import Jsonb

from ...db.catalogue import Target


@dataclass(frozen=True)
class Reports:
    """Keep anonymous submission and verified moderation on different service logins."""

    target: Target

    def enabled(self, catalogue: UUID) -> bool:
        """Read the current public intake switch without inspecting any report."""
        with self.target.transaction("intake", "intake_setting", readonly=True) as db:
            return db.execute("SELECT api.intake_setting(%s)", (catalogue,)).fetchone()[0]

    def set_enabled(self, digest: str, catalogue: UUID, enabled: bool, reason: str) -> bool:
        """Change the switch as a verified manager of this catalogue."""
        with self.target.editor(digest, "intake_setting") as (db, _):
            return db.execute("SELECT api.intake_setting(%s,%s,%s)", (catalogue, enabled, reason)).fetchone()[0]

    def new_service(self, catalogue: UUID, request: UUID, name: str) -> UUID:
        """Submit a name only, preserving the original request key across delivery retries."""
        if not isinstance(name, str) or not name.strip():
            raise ValueError("service_name_required")
        with self.target.transaction("intake", "report_submit") as db:
            return db.execute("SELECT api.report_submit(%s,%s,'new_service',%s)",
                              (catalogue, request, Jsonb([{"name": name}]))).fetchone()[0]

    def inbox(self, digest: str, catalogue: UUID, *, offset=0):
        """Read one page of general inbox summaries within a verified catalogue scope."""
        with self.target.editor(digest, "report_inbox", purpose="read", resource=catalogue) as (db, _):
            return [row[0] for row in db.execute("SELECT * FROM api.report_inbox(%s,p_offset => %s)",
                                                 (catalogue, offset))]
