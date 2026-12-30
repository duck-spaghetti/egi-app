"""One checked ai_worker transaction per lease or settlement operation on egi_catalogue."""

from dataclasses import dataclass
from uuid import UUID

from psycopg.types.json import Jsonb

from ....db.catalogue import Target


@dataclass(frozen=True)
class CatalogueQueue:
    """Keep the worker separate from the editor, operator and model transport."""

    target: Target

    def claim(self, process: UUID):
        """Lease one eligible excerpt. Only the redacted text may leave the worker."""
        with self.target.transaction("ai_worker", "ai_claim") as db:
            return db.execute("SELECT api.ai_claim(%s)", (process,)).fetchone()[0]

    def dispatch(self, claim: dict) -> UUID:
        """Commit the reservation before returning permission to send exactly once."""
        with self.target.transaction("ai_worker", "ai_dispatch") as db:
            dispatch = db.execute("SELECT api.ai_dispatch(%s,%s)", (claim["job_id"], claim["lease"])).fetchone()[0]
        return dispatch

    def heartbeat(self, claim: dict, dispatch: UUID) -> bool:
        """Renew a live dispatch. A refusal or an error ends renewal."""
        with self.target.transaction("ai_worker", "ai_heartbeat") as db:
            return db.execute("SELECT api.ai_heartbeat(%s,%s,%s)",
                              (claim["job_id"], claim["lease"], dispatch)).fetchone()[0]

    def finish(self, claim: dict, dispatch: UUID, *, usage: dict, results: list) -> str:
        """Settle known usage. Only an identical completion may be replayed."""
        with self.target.transaction("ai_worker", "ai_finish") as db:
            return db.execute("SELECT api.ai_finish(%s,%s,%s,%s,%s)",
                              (claim["job_id"], claim["lease"], dispatch, Jsonb(usage), Jsonb(results))).fetchone()[0]

    def fail(self, claim: dict, dispatch: UUID | None, code: str) -> str:
        """Keep unknown usage after dispatch reserved for the independent operator."""
        with self.target.transaction("ai_worker", "ai_fail") as db:
            return db.execute("SELECT api.ai_fail(%s,%s,%s,%s)",
                              (claim["job_id"], claim["lease"], dispatch, code)).fetchone()[0]
