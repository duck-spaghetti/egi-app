"""Render the private editor shell using existing editorial identity and catalogs."""
from uuid import UUID

from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from .fields import dictionary, references
from .http import PreparationRoute, session
from ..moderation.router import moderation

router = APIRouter(prefix='/moderazione/contribuisci', route_class=PreparationRoute)


@router.get('')
@router.get('/')
async def editor(request: Request):
    """Render an authenticated shell; originals and cards load through private APIs."""
    module = moderation(request)
    digest = session(request)

    def context():
        """Read only registered source metadata as the freshly verified person."""
        with module.desk.acting(digest) as (connection, person):
            sources = connection.execute('SELECT source_id::text AS id,name FROM sources.registry ORDER BY name,source_id').fetchall()
            return person, sources, references(connection)
    person, sources, options = await run_in_threadpool(context)
    return module.render(request, 'preparations.html', person,
        preparation_context={'sources': sources, 'fields': dictionary(), 'references': options,
            'actor_id': person['actor_id'],
            'capabilities': {'item_payload_versions': [1, 2, 3], 'interpretation_result_versions': [1, 2],
                'workbench_protocol_versions': [1]},
            'text': module.catalog.languages['it']['community']})


@router.get('/{workspace}/foglio')
async def worksheet(request: Request, workspace: UUID):
    """Open the worksheet for a verified member of the selected preparation."""
    module = moderation(request)
    digest = session(request)

    def context():
        """Read the workspace and caller from the same authorized transaction."""
        with module.desk.acting(digest) as (connection, person):
            result = connection.execute('SELECT preparation.read_workspace(%s) AS result', (workspace,)).fetchone()
            return person, result['result']
    person, data = await run_in_threadpool(context)
    from .worksheet import FIELDS
    catalog = module.catalog.languages['it']['community']
    labels = {**catalog['field_labels'], 'organization_name': catalog['literal_org'],
              'category_label': catalog['literal_category'], 'address': catalog['field_labels']['formatted'],
              'course': catalog['worksheet_course']}
    return module.render(request, 'worksheet.html', person, workspace=data, worksheet_fields=FIELDS,
                         worksheet_labels={key: labels[key] for key in FIELDS},
                         development_drafts=request.app.state.resources.configuration.development_drafts)
