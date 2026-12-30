"""Handle private submissions, tracking and scoped review on the 016 catalogue."""

from dataclasses import dataclass, field
import secrets
from uuid import UUID, uuid4

from psycopg.errors import InsufficientPrivilege
from psycopg.types.json import Jsonb

from ...db.catalogue import Target
from ..moderation.auth import token_hash


@dataclass(frozen=True)
class VisitorRequest:
    """Issue once at explicit submission. Retain the same pair for an uncertain retry."""

    request_id: UUID = field(default_factory=uuid4)
    code: str = field(default_factory=lambda: secrets.token_urlsafe(32), repr=False)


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

    def policy(self, catalogue: UUID) -> dict:
        """Expose only the file-free visitor policy, even if an operator enables storage elsewhere."""
        with self.target.transaction("intake", "visitor_policy", readonly=True) as db:
            policy = db.execute("SELECT api.visitor_policy(%s)", (catalogue,)).fetchone()[0]
        if policy.get("public_ai") is not False or "source_id" in policy:
            raise ValueError("unexpected_public_policy")
        return {**policy, "attachments": False}

    def configure(self, digest: str, catalogue: UUID, revision: int, patch: dict, reason: str) -> int:
        """Change only text submission settings under a verified manager and expected revision."""
        if not patch or patch.keys() - {"general", "new_service", "reports_hour"}:
            raise ValueError("unsupported_visitor_setting")
        with self.target.editor(digest, "visitor_configure") as (db, _):
            return db.execute("SELECT api.visitor_configure(%s,%s,%s,%s)",
                              (catalogue, revision, Jsonb(patch), reason)).fetchone()[0]

    def submit(self, catalogue: UUID, request: VisitorRequest, kind: str, *, text: str | None = None,
               name: str | None = None, urls: tuple[str, ...] = (), contact: dict | None = None,
               version: UUID | None = None, binding: UUID | None = None, address: str | None = None,
               access: str | None = None, point: tuple[float, float] | None = None) -> UUID:
        """Submit a tracked form without uploads. Keep the report ID internal to the application."""
        form = {"kind": kind}
        if kind == "listing" and version is not None:
            form["version"] = str(version)
            if binding is not None:
                form["binding"] = str(binding)
        elif kind not in ("general", "new_service") or version is not None or binding is not None:
            raise ValueError("invalid_visitor_target")
        if name is not None:
            if kind != "new_service" or not isinstance(name, str) or not name.strip():
                raise ValueError("invalid_service_name")
            entry = {"name": name}
            if address:
                entry["address"] = address
            if access:
                entry["access"] = access
            form["entries"] = [entry]
        elif address or access:
            raise ValueError("invalid_service_entry")
        if point is not None:
            form["lon"], form["lat"] = point
        if text is not None:
            form["text"] = text
        if urls:
            form["urls"] = urls
        if contact is not None:
            if contact.get("consent") is not True or contact.keys() - {"consent", "email", "name", "phone"}:
                raise ValueError("invalid_private_contact")
            form["private"] = contact
        with self.target.transaction("intake", "visitor_submit") as db:
            return db.execute("SELECT api.visitor_submit(%s,%s,%s,%s,'{}'::uuid[])",
                              (catalogue, request.request_id, token_hash(request.code), Jsonb(form))).fetchone()[0]

    def status(self, code: str) -> str:
        """Resolve the private bearer code to one public state. Unknown and expired codes look alike."""
        try:
            with self.target.transaction("intake", "visitor_status", readonly=True) as db:
                state = db.execute("SELECT api.visitor_status(%s)", (token_hash(code),)).fetchone()[0]
        except InsufficientPrivilege:
            raise PermissionError("receipt_unavailable") from None
        if state not in ("received", "reviewing", "accepted", "archived"):
            raise ValueError("unexpected_visitor_status")
        return state

    def new_service(self, catalogue: UUID, request: UUID, name: str) -> UUID:
        """Preserve the untracked name-only compatibility path and the original request key."""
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

    def detail(self, digest: str, catalogue: UUID, report: UUID, *, contact=False) -> dict:
        """Read the recorded target, its divergence and visitor links under the reviewer's scope."""
        with self.target.editor(digest, "report_detail", purpose="read", resource=catalogue) as (db, _):
            return db.execute("SELECT api.report_detail(%s,%s,%s)", (catalogue, report, contact)).fetchone()[0]

    def route_service(self, digest: str, catalogue: UUID, report: UUID, revision: int,
                      request: UUID, name: str, reason: str) -> UUID:
        """Link a reviewed service suggestion to its general report, preserving both receipts."""
        if not name.strip():
            raise ValueError("service_name_required")
        destination = Jsonb({"kind": "new_service", "entries": [{"name": name}]})
        with self.target.editor(digest, "visitor_route") as (db, _):
            return db.execute("SELECT api.visitor_route(%s,%s,%s,%s,%s,%s)",
                              (catalogue, report, revision, request, destination, reason)).fetchone()[0]
