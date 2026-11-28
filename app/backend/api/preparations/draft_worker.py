"""Claim and settle private development jobs with a scoped login and a local Responses transport."""
import psycopg
from psycopg.types.json import Jsonb

from .interpretation import field_drafts


def selected_fields(sources):
    """Interpret one bounded projection with the same closed adapter contract as a live exchange."""
    return field_drafts.interpret(sources, field_drafts.development_adapter())


def run_visitor_once(dsn):
    """Release the claim transaction before dispatch, then finish using its private lease."""
    with psycopg.connect(dsn, connect_timeout=3, options='-c statement_timeout=15000') as connection:
        job = connection.execute('SELECT editorial.claim_visitor_analysis()').fetchone()[0]
    if job is None:
        return None
    sources = [{'text': job['text'], 'fields': list(field_drafts.VISITOR_FIELDS)}]
    valid, errors = selected_fields(sources)
    result = {'candidates': [{k: v for k, v in candidate.items() if k != 'slot'} for candidate in valid[:10]]}
    if errors and not valid:
        result = {'error': 'failed'}
    with psycopg.connect(dsn, connect_timeout=3, options='-c statement_timeout=15000') as connection:
        return connection.execute('SELECT editorial.finish_visitor_analysis(%s,%s,%s)',
                                  (job['job_id'], job['lease'], Jsonb(result))).fetchone()[0]


def run_worksheet_once(dsn):
    """Complete a durable batch job without receiving row IDs, editorial identity or attachment bytes."""
    with psycopg.connect(dsn, connect_timeout=3, options='-c statement_timeout=15000') as connection:
        job = connection.execute('SELECT preparation.claim_worksheet_analysis()').fetchone()[0]
    if job is None:
        return None
    valid, errors = selected_fields(job['sources'])
    result = {'candidates':valid,'diagnostics':errors}
    with psycopg.connect(dsn, connect_timeout=3, options='-c statement_timeout=15000') as connection:
        return connection.execute('SELECT preparation.finish_worksheet_analysis_job(%s,%s,%s)',
                                  (job['job_id'], job['lease'], Jsonb(result))).fetchone()[0]


class DevelopmentWorker:
    """Alternate queue priority after each poll to serve both visitor and moderator drafts."""

    def __init__(self, dsn):
        """Use only the separately supplied preparation-worker connection."""
        self.dsn = dsn
        self.order = (run_visitor_once,run_worksheet_once)

    def run_once(self):
        """Process at most one job across the two durable development queues."""
        first, second = self.order
        self.order = (second,first)
        return first(self.dsn) or second(self.dsn)
