"""Scoped preparation operations over an injected, already authorized transaction.

Library keeps UUID ownership, bounded reads, safe error codes and the single CM
writer together. It never creates sessions, chooses a database or accepts an actor.
The local composition supplies the reviewed transaction factory.
"""
import json
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb


class LibraryFailure(Exception):
    """Expose a fixed HTTP status/code without database diagnostics or raw input."""

    def __init__(self, status, code):
        """Keep only the reviewed, content-free failure classification."""
        super().__init__(code)
        self.status, self.code = status, code


def database_failure(error):
    """Classify a DB refusal once without retaining its SQL, payload or diagnostics."""
    state = error.sqlstate
    if state == 'P0002':
        return LibraryFailure(404, 'preparation_not_found')
    if state == '42501':
        if error.diag.message_primary in ('library_actor_inactive', 'session_invalid', 'session_required',
                                         'local_session_invalid', 'local_operator_required'):
            return LibraryFailure(401, 'session_invalid')
        return LibraryFailure(403, 'permission_denied')
    if state in ('40001', '23505', '55P03', '40P01'):
        return LibraryFailure(409, 'preparation_changed')
    if state == '55000':
        return LibraryFailure(409, 'preparation_read_only')
    if state in ('22023', '22P02', '23514'):
        return LibraryFailure(422, 'invalid_request')
    return LibraryFailure(503, 'context_unavailable')


class Library:
    """Read and mutate exactly one owned preparation in each verified transaction."""

    def __init__(self, transaction):
        """Require a context factory that verifies the configured local session."""
        self.transaction = transaction

    def run(self, action):
        """Commit one bounded operation or translate its refusal without SQL details."""
        try:
            with self.transaction() as connection:
                return action(connection)
        except LibraryFailure:
            raise
        except psycopg.Error as error:
            raise database_failure(error) from None
        except ValueError as error:
            if str(error) in ('request_key_conflict', 'draft_version_conflict', 'proposal_is_stale'):
                raise LibraryFailure(409, 'preparation_changed') from None
            raise LibraryFailure(422, 'invalid_request') from None
        except (KeyError, TypeError, AttributeError):
            raise LibraryFailure(422, 'invalid_request') from None

    @staticmethod
    def identifier(value):
        """Normalize UUIDs; identity never comes from a title, path or source key."""
        return UUID(str(value))

    @staticmethod
    def page(offset, limit):
        """Apply the approved default50/max200 read bounds before touching SQL."""
        if type(offset) is not int or type(limit) is not int or offset < 0 or not 1 <= limit <= 200:
            raise LibraryFailure(422, 'invalid_request')
        return offset, limit

    @staticmethod
    def bounded(value, limit=50):
        """Refuse an oversized compact page instead of truncating it silently."""
        if len(json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()) > 512 * 1024 * max(1, (limit + 49) // 50):
            raise LibraryFailure(413, 'page_too_large')
        return value

    def preparations(self, offset=0, limit=50):
        """List authorized compact descriptors, including explicit provider availability."""
        offset, limit = self.page(offset, limit)
        return self.run(lambda db: self.bounded(db.execute(
            'SELECT editorial.list_preparations(%s,%s)', (offset, limit)).fetchone()[0], limit))

    def descriptor(self, preparation):
        """Read metadata and named capabilities for one authorized preparation."""
        return self.run(lambda db: db.execute('SELECT editorial.preparation_descriptor(%s)',
                                              (self.identifier(preparation),)).fetchone()[0])

    def items(self, preparation, offset=0, limit=50):
        """Read only the selected preparation's paged item summaries."""
        offset, limit = self.page(offset, limit)
        return self.run(lambda db: self.bounded(db.execute(
            'SELECT editorial.list_preparation_items(%s,%s,%s)',
            (self.identifier(preparation), offset, limit)).fetchone()[0], limit))

    def item(self, preparation, item, version=None):
        """Read a current or exact historic version after membership authorization."""
        return self.run(lambda db: db.execute('SELECT editorial.read_preparation_item(%s,%s,%s)',
            (self.identifier(preparation), self.identifier(item),
             self.identifier(version) if version is not None else None)).fetchone()[0])

    def archive(self, preparation):
        """Read the selected retained archive only after the DB rechecks its digest."""
        return self.run(lambda db: db.execute('SELECT editorial.read_preparation_archive(%s)',
                                              (self.identifier(preparation),)).fetchone()[0])

    def preview_union(self, parents, title, request_key):
        """Freeze explicitly chosen parent metadata/item versions without creating C."""
        return self.run(lambda db: db.execute('SELECT editorial.prepare_preparation_union(%s,%s,%s)',
            (Jsonb(parents), title, self.identifier(request_key))).fetchone()[0])

    def union(self, attempt, offset=0, limit=50):
        """Read a bounded union attempt and its exact origin references."""
        offset, limit = self.page(offset, limit)
        return self.run(lambda db: self.bounded(db.execute(
            'SELECT editorial.read_preparation_union(%s,%s,%s)',
            (self.identifier(attempt), offset, limit)).fetchone()[0], limit))

    def confirm_union(self, attempt, digest, request_key):
        """Confirm one frozen attempt atomically, retaining its durable replay receipt."""
        def confirm(db):
            """Use the approved batch ceiling without changing per-operation lock limits."""
            db.execute("SET LOCAL statement_timeout='45s'")
            return db.execute('SELECT editorial.confirm_preparation_union(%s,%s,%s)',
                (self.identifier(attempt), digest, self.identifier(request_key))).fetchone()[0]
        return self.run(confirm)

    def save_private(self, preparation, item, version, changes, review, reason, request_key):
        """Use the derived work writer; root calls are refused rather than duplicated."""
        return self.run(lambda db: db.execute('SELECT editorial.save_preparation_work(%s,%s,%s,%s,%s,%s,%s)',
            (self.identifier(preparation), self.identifier(item), self.identifier(version),
             Jsonb(changes), review, reason, self.identifier(request_key))).fetchone()[0])

    def resolve_identity(self, preparation, kept, retired, kept_version, retired_version, reason, request_key):
        """Record an explicit pairwise local decision without a canonical merge."""
        return self.run(lambda db: db.execute('SELECT editorial.resolve_preparation_identity(%s,%s,%s,%s,%s,%s,%s)',
            tuple(self.identifier(value) for value in (preparation, kept, retired, kept_version, retired_version))
            + (reason, self.identifier(request_key))).fetchone()[0])

    def save(self, preparation, item, version, changes, review, reason, request_key, decisions=None):
        """Share CM validation/writer while retaining derived versions and exact replay."""
        def write(db):
            """Authorize before history lookup; mutate only the selected item's writer."""
            from .decisions import baseline, save, validate
            pid, owned, expected, key = (self.identifier(value) for value in (preparation, item, version, request_key))
            if not isinstance(changes, dict) or not isinstance(review, str) or not 1 <= len(review.strip()) <= 200:
                raise LibraryFailure(422, 'invalid_request')
            if not isinstance(reason, str) or not 1 <= len(reason.strip()) <= 2000:
                raise LibraryFailure(422, 'invalid_request')
            if decisions is not None and not isinstance(decisions, dict):
                raise LibraryFailure(422, 'invalid_request')
            db.execute('SELECT governance.lock_operation()')
            current = db.execute('SELECT editorial.read_preparation_item(%s,%s,NULL)', (pid, owned)).fetchone()[0]
            context = db.execute('SELECT editorial.resolve_preparation_item(%s,%s,%s,%s)',
                (pid, owned, self.identifier(current['item_version_id']), 'edit')).fetchone()[0]
            previous = db.execute('SELECT editorial.read_preparation_item(%s,%s,%s)', (pid, owned, expected)).fetchone()[0]
            before = {**baseline(previous['original']), **previous['draft'].get('edits', {})}
            if not set(changes) <= before.keys():
                raise LibraryFailure(422, 'invalid_request')
            values = {**before, **changes}
            if context.get('target_kind') == 'derived':
                if decisions:
                    raise LibraryFailure(422, 'invalid_request')
                # A stale successful call may only return a matching durable receipt.
                # Do not rerun mutable vocabulary validation on that exact replay.
                if current['item_version_id'] == str(expected):
                    concepts = db.execute("SELECT payload->'concepts' FROM editorial.catalogue_archives WHERE archive='metadata'").fetchone()
                    if not concepts:
                        raise LibraryFailure(503, 'context_unavailable')
                    normalized = validate(before, values, concepts[0])
                    if normalized != values:
                        raise LibraryFailure(422, 'normalization_required')
                result = db.execute('SELECT editorial.save_preparation_work(%s,%s,%s,%s,%s,%s,%s)',
                    (pid, owned, expected, Jsonb(changes), review, reason, key)).fetchone()[0]
            else:
                result = save(db, dict(service_id=context['source_key'], request_key=str(key),
                    expected_version=previous['version'], edits=values, review=review, reason=reason,
                    decisions=decisions or {}))
                actual = db.execute('SELECT revision_id FROM editorial.catalogue_versions WHERE source_key=%s AND version=%s',
                    (context['source_key'], result['version'])).fetchone()[0]
                result = dict(preparation_id=str(pid), item_id=str(owned), item_version_id=str(actual),
                              version=result['version'], receipt=str(result['receipt']), schema_version=1)
            return {**result, 'committed': True}
        return self.run(write)
