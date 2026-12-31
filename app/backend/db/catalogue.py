"""Attested, single-operation access to the catalogue provider over local libpq services."""

from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path

import psycopg
from psycopg.pq import TransactionStatus


PROVIDER = "2ff96666f5d74ad798aed4b21a3635f44745f790"
BASELINE = ("egi_catalogue", "020_retained_decisions", "4d472cb80eb825efc35ae5030dea3bd6b4de8e5c")
PURGE_BASELINE = ("egi_catalogue", "021_preparation_purge", "2aac7ffe6c3095d423b3f14806472863a7a1351f")
API_SIZE = 165
# Derived from the pinned SQL inventory and checked again by checks/catalogue_preflight.py.
SIGNATURES_SHA256 = "fbe83f67589996e017ade575b6fddb93ebfb5116b7f7e6f886e48efc2f9066d5"
COLUMNS = (("project", 25), ("terminal_change", 25), ("change_id", 25))  # PostgreSQL text OID
# Expected effective grants from the pinned dictionary. An equal number of
# different grants must fail even when the immediate operation is still allowed.
EXECUTIONS = {
    "session_broker": frozenset("""
        accept_invitation adapter_baseline close_session oidc_account open_session password_material
        read_invitation
    """.split()),
    "app_editor": frozenset("""
        activity adapter_baseline address_lookup address_status address_suggest adoption_apply adoption_cancel
        adoption_preview adoption_resolve adoption_stage ai_budget ai_cancel ai_read ai_request ai_select
        automation_grant calendar_publish calendars catalogue_check catalogue_create catalogue_detail
        catalogue_export catalogue_facets catalogue_field_evidence catalogue_header catalogue_history
        catalogue_lineage catalogue_opening catalogue_overview catalogue_rows catalogue_settings
        catalogue_snapshot catalogue_supplements catalogues contact_protect contact_resolve contributions
        create_account deactivate_account edition_receipts edition_seal edition_value evidence_read
        evidence_suppress hsds_rows intake_setting languages list_accounts list_sessions position_impacts
        position_observe position_request position_review preparation_compare preparation_create
        preparation_freeze preparation_history preparation_ingest preparation_inputs preparation_link
        preparation_list preparation_original preparation_passage preparation_read preparation_recover
        preparation_recovery_preview preparation_relate preparation_relations preparation_rename preparation_run
        preparation_save
        preparation_trash public_sequence register_language registry_begin reinstate_listing
        reissue_invitation release_activate release_compare release_freeze release_history release_review
        report_action report_detail report_inbox report_prepare report_relocate report_submit revise_listing revoke_session
        service_area set_grants source_admit source_list source_register sync_history territories
        territory_save translation_propose translation_publish translation_review translation_worklist
        verify_listing verify_session visibility_set
        visitor_admit visitor_configure visitor_evidence visitor_policy visitor_route
        vocabulary_axes vocabulary_mapping vocabulary_terms
        withdraw_listing withdrawal_status
    """.split()),
    "ai_worker": frozenset("""
        adapter_baseline ai_claim ai_dispatch ai_fail ai_finish ai_heartbeat
    """.split()),
    "intake": frozenset("""
        adapter_baseline intake_setting report_submit visitor_policy visitor_status visitor_submit
    """.split()),
    "map_reader": frozenset("""
        adapter_baseline address_lookup address_status address_suggest catalogue_check catalogue_detail
        catalogue_export catalogue_facets catalogue_header catalogue_opening catalogue_rows catalogue_snapshot
        catalogue_supplements catalogues hsds_rows languages public_sequence territories
    """.split()),
    "transport_reader": frozenset("""
        adapter_baseline transport_departures transport_trip_patterns transport_version
    """.split()),
}


class Unavailable(Exception):
    """Expose only the preflight failure class, never connection parameters or SQL details."""


def require_signatures(signatures):
    """Check all routine names, arguments including defaults, and results regardless of row order."""
    canonical = json.dumps(sorted(signatures), separators=(",", ":")).encode()
    if hashlib.sha256(canonical).hexdigest() != SIGNATURES_SHA256:
        raise Unavailable("wrong_signatures")


def require_baseline(columns, rows, *, profile=None):
    """Reject missing, extra, renamed, mistyped or mismatched attestation results."""
    accepted = (BASELINE, PURGE_BASELINE) if profile == "app_editor" else (BASELINE,)
    if tuple(columns) != COLUMNS or len(rows) != 1 or rows[0] not in accepted:
        raise Unavailable("baseline_mismatch")


@dataclass(frozen=True)
class Target:
    """Check service routing against a separately supplied expected local target."""

    services: Path
    socket: Path
    port: int
    database: str

    def service(self, profile, environment):
        """Refuse foreign profiles, relative files and ambient libpq overrides."""
        if (profile not in EXECUTIONS or not self.services.is_absolute() or not self.socket.is_absolute()
                or {key for key in environment if key.startswith("PG")} != {"PGSERVICEFILE"}
                or environment["PGSERVICEFILE"] != str(self.services)):
            raise Unavailable("invalid_service")
        return f"service={profile}"

    def _identity(self, db, profile):
        """Require the designated Unix socket, DB, login and exactly one inherited group."""
        login = f"dev_{profile}"
        info = db.info
        if (info.host, info.port, info.dbname, info.user) != (str(self.socket), self.port, self.database, login):
            raise Unavailable("wrong_endpoint")
        identity = db.execute("""
            SELECT current_database(), session_user, current_user, current_setting('port'),
                   inet_server_addr() IS NULL, current_setting('transaction_read_only')
        """).fetchone()
        if identity != (self.database, login, login, str(self.port), True, "on"):
            raise Unavailable("wrong_identity")
        memberships = db.execute("""
            SELECT g.rolname, m.inherit_option, m.admin_option
              FROM pg_catalog.pg_auth_members m
              JOIN pg_catalog.pg_roles u ON u.oid = m.member
              JOIN pg_catalog.pg_roles g ON g.oid = m.roleid
             WHERE u.rolname = session_user
        """).fetchall()
        if memberships != [(f"egi_{profile}", True, False)]:
            raise Unavailable("wrong_group")

    def attest(self, db, profile, required=()):
        """Finish a fresh read-only transaction before allowing work on this connection."""
        if profile not in EXECUTIONS or db.info.transaction_status != TransactionStatus.IDLE:
            raise Unavailable("invalid_preflight")
        try:
            with db.transaction():
                db.execute("SET TRANSACTION READ ONLY")
                self._identity(db, profile)
                result = db.execute("SELECT * FROM api.adapter_baseline()")
                require_baseline(((col.name, col.type_code) for col in result.description), result.fetchall(),
                                 profile=profile)
                permissions = db.execute("""
                    SELECT p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
                           has_function_privilege(p.oid, 'EXECUTE'),
                           has_function_privilege(%s::name, p.oid, 'EXECUTE')
                      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
                     WHERE n.nspname='api' AND has_schema_privilege(n.oid, 'USAGE')
                """, (f"egi_{profile}",)).fetchall()
                require_signatures(row[:3] for row in permissions)
                allowed = {name for name, _, _, granted, _ in permissions if granted}
                if (allowed != EXECUTIONS[profile]
                        or any(granted != inherited for _, _, _, granted, inherited in permissions)
                        or not allowed.issuperset(required)):
                    raise Unavailable("wrong_privileges")
        except psycopg.Error as error:
            raise Unavailable(error.sqlstate or "attestation_failed") from None
        if db.info.transaction_status != TransactionStatus.IDLE:
            raise Unavailable("unfinished_preflight")

    @contextmanager
    def transaction(self, profile, *required, readonly=False, snapshot=False):
        """Open a new checked login per operation. Never transfer an attestation or session."""
        service = self.service(profile, os.environ)
        try:
            db = psycopg.connect(service, connect_timeout=3)
        except psycopg.Error as error:
            raise Unavailable(error.sqlstate or "connection_failed") from None
        with db:
            self.attest(db, profile, required)
            db.isolation_level = (psycopg.IsolationLevel.REPEATABLE_READ if snapshot
                                  else psycopg.IsolationLevel.READ_COMMITTED)
            db.read_only = readonly or profile in ("map_reader", "transport_reader")
            with db.transaction():
                yield db

    @contextmanager
    def editor(self, digest, *required, purpose="write", resource=None, item=None):
        """Bind the verified person before any protected work, including writable read snapshots."""
        with self.transaction("app_editor", "verify_session", *required, snapshot=purpose == "read") as db:
            identity = db.execute("SELECT api.verify_session(%s,%s,%s,%s)",
                                  (digest, purpose, resource, item)).fetchone()[0]
            yield db, identity
