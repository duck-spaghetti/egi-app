"""What is left to evaluate in the verified preparation: agent proposals and open private reports."""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from .consulta import organization
from .local import connect

router = APIRouter()

OPEN_DECISIONS = ('pending', 'deferred')
OPEN_REPORTS = ('received', 'open', 'in_progress')


@router.get('/api/community/moderazione')
def moderation(request: Request):
    """Items of this preparation's cards only, with the service, entity and places each belongs to."""
    preparation = request.state.preparation_id
    with connect() as db:
        agent = db.execute("""SELECT q.source_key, q.finding, q.payload->>'title', q.payload->>'explanation',
                q.payload->>'producer', q.payload->>'created_at', q.payload->>'priority', coalesce(q.decision->>'action','pending')
            FROM editorial.catalogue_queue q
            JOIN editorial.preparation_members m ON m.source_key=q.source_key AND m.preparation_id=%s
            WHERE coalesce(q.decision->>'action','pending') = ANY(%s)
            ORDER BY q.payload->>'created_at' DESC, q.finding""", (preparation, list(OPEN_DECISIONS))).fetchall()
        managed = db.execute("SELECT to_regprocedure('editorial.private_report_current(uuid)') IS NOT NULL").fetchone()[0]
        state = "editorial.private_report_current(r.report_id)->>'state'" if managed else "'received'"
        reports = db.execute(f"""SELECT * FROM (SELECT m.source_key, r.report_id::text, r.message, r.submitted_at, {state} AS state
            FROM editorial.private_item_reports r
            JOIN editorial.preparation_members m ON m.item_id=r.item_id AND m.preparation_id=r.preparation_id
            WHERE r.preparation_id=%s) open WHERE state = ANY(%s)
            ORDER BY submitted_at DESC""", (preparation, list(OPEN_REPORTS))).fetchall()
        keys = sorted({row[0] for row in agent} | {row[0] for row in reports})
        cards = db.execute("""SELECT c.summary, h.draft#>>'{edits,name}' FROM editorial.catalogue_cards c
            LEFT JOIN editorial.catalogue_heads h ON h.source_key=c.source_key WHERE c.source_key = ANY(%s)""", (keys,)).fetchall()
    items = [{'kind': 'agent', 'id': finding, 'service': key, 'title': title or 'Proposta', 'text': text or '',
              'producer': producer or 'Agente', 'at': at, 'priority': priority, 'state': action}
             for key, finding, title, text, producer, at, priority, action in agent]
    items += [{'kind': 'report', 'id': report, 'service': key, 'title': ' '.join(message.split())[:120], 'text': message,
               'producer': 'Segnalazione privata', 'at': at.isoformat(), 'priority': None, 'state': state,
               'href': f'/community/preparazioni/{preparation}/segnalazioni/{report}'}
              for key, report, message, at, state in reports]
    services = {}
    for summary, name in cards:
        card = dict(summary, name=name or summary['name'])
        services[card['id']] = {'name': card['name'], 'organization': organization(card), 'address': card.get('address') or '',
            'places': [{'key': p['key'], 'name': p.get('name') or p.get('address') or '', 'address': p.get('address') or ''}
                       for p in card.get('places') or [] if p.get('key')]}
    return JSONResponse({'items': items, 'services': services}, headers={'Cache-Control': 'no-store'})
