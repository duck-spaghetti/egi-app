"""Read an explicitly mounted private display export and the fixed existing loopback catalogue.

LocalCatalogues selects a read-only Preview per request. It is composed only by the
local launcher, never enabled by a client header or ordinary app configuration.
The service reader allows only fixed GET operations. LocalAddressCatalogue separately
reuses three existing read-only address POSTs; neither accepts arbitrary URLs or redirects.
"""
import hashlib
import http.client
import json
from urllib.parse import urlencode
from .service import Preview
from .schemas import PreviewSelection
from .exceptions import PreviewError
from ...http import Failure, unique_object, reject_constant


class LocalCatalogues(Preview):
    """Own fixed private display views without changing canonical readers or stores."""
    def __init__(self, path, *, address_catalogue=False, private_views=None):
        """Mount only operator-configured immutable files; paired unit views share one document."""
        documents = {}
        def document_at(selected_path):
            """Read and validate each immutable path once for paired private views."""
            selected_path = selected_path.resolve()
            if selected_path not in documents:
                body = selected_path.read_bytes()
                document = json.loads(body)
                if (document.get('status') != 'unreviewed_operator_export'
                        or len(document['rows']) != document['counts']['display_cards']
                        or len({row['id'] for row in document['rows']}) != len(document['rows'])):
                    raise ValueError('Invalid local display projection')
                documents[selected_path] = document, hashlib.sha256(body).hexdigest()
            return documents[selected_path]
        baseline, digest = document_at(path)
        self.document, self.view_digest = baseline, digest
        self.views = {}
        configurations = {'provisional': {'path': path, 'label': 'Provvisorio · non approvato', 'kind': 'offerings'}}
        for key, spec in (private_views or {}).items():
            if key in {'legacy', 'provisional'} or not isinstance(key, str) or not 1 <= len(key) <= 80:
                raise ValueError('Invalid or reserved local catalogue key')
            configurations[key] = spec
        for key, spec in configurations.items():
            try:
                document, digest = document_at(spec['path'])
                kind, partition = spec.get('kind', 'offerings'), spec.get('partition')
                if kind not in {'offerings', 'source_units'} or partition not in {None, 'ready', 'problem'}:
                    raise ValueError('Invalid local view kind/partition')
                rows = document['rows']
                if kind == 'source_units':
                    assessment = document.get('assessment', {})
                    if (assessment.get('completed') is not True or assessment.get('normative_validation_run') is not True
                            or assessment.get('validation_errors') != 0
                            or any(type(row.get('preview_readiness', {}).get('ready')) is not bool for row in rows)):
                        raise ValueError('Incomplete unit assessment')
                    ready = [row for row in rows if row['preview_readiness']['ready']]
                    problems = [row for row in rows if not row['preview_readiness']['ready']]
                    if (len(rows) != assessment.get('native_units')
                            or len(ready) != assessment.get('ready_units')
                            or len(problems) != assessment.get('problem_units')):
                        raise ValueError('Incomplete native unit coverage')
                    rows = ready if partition == 'ready' else problems if partition == 'problem' else rows
                counts = {**document['counts'], 'display_cards': len(rows)}
                metadata = {'available': True, 'key': key, 'label': spec['label'], 'mode': 'private', 'kind': kind,
                            'partition': partition, 'counts': counts, 'viewDigest': digest,
                            'viewVersion': document.get('view_version'), 'source_exports': document.get('source_exports', {}),
                            'assessment': document.get('assessment') if kind == 'source_units' else None}
                self.views[key] = {'document': document, 'digest': digest, 'rows': rows,
                                   'by_id': {row['id']: row for row in rows}, 'counts': counts, 'metadata': metadata}
            except (OSError, ValueError, KeyError, TypeError):
                if key == 'provisional':
                    raise
                self.views[key] = {'unavailable': True, 'metadata': {
                    'key': key, 'label': spec['label'], 'mode': 'private',
                    'kind': spec.get('kind'), 'partition': spec.get('partition'),
                    'available': False, 'assessment': None, 'counts': {}}}
        self.local_catalogues = {**self.views['provisional']['metadata'], 'enabled': True,
                                 'addressCatalogue': address_catalogue,
                                 'views': [{'key': 'legacy', 'label': 'Precedente', 'mode': 'legacy', 'kind': 'offerings'},
                                           *[view['metadata'] for view in self.views.values()]]}
        self.by_id = self.views['provisional']['by_id']
        self.summaries = [self.summary(row, self.view_digest) for row in baseline['rows']]

    def summary(self, row, digest=None):
        """Keep map/facet summaries small; full unit problems/graph and typed facts remain lazy."""
        if not row.get('preview_members') and not row.get('preview_unit'):
            return row
        fields = {'entry_key', 'source', 'title', 'source_url', 'kind'}
        result = {**row, 'preview_members': [{key: value for key, value in member.items() if key in fields}
                                            for member in row.get('preview_members', [])],
                  'preview_detail_available': True, 'preview_view_digest': digest or self.view_digest}
        if 'preview_related_members' in result:
            result['preview_related_members'] = []
        if 'preview_readiness' in result:
            readiness = result['preview_readiness']
            keys = {'ready', 'schema_valid', 'referentially_closed', 'structured_complete',
                    'intended_entry_exportable', 'publication_ready', 'problem_count',
                    'problem_codes', 'export_object_count'}
            result['preview_readiness'] = {key: value for key, value in readiness.items() if key in keys}
            result['preview_unit'] = {key: value for key, value in row['preview_unit'].items()
                                      if key in {'native_key', 'roles', 'offering_count'}}
            for key in ('source_values', 'source_locator', 'review_required'):
                result.pop(key, None)
        return result

    def select(self, key, detail_id=None):
        """Resolve one allowlisted view and exact detail inside that view, never another dataset."""
        if key == 'legacy':
            if detail_id is not None:
                raise PreviewError(404)
            return SelectedCatalogue(self.document, key)
        if detail_id is not None and len(detail_id) > 512:
            raise PreviewError(422)
        view = self.views.get(key)
        if view is None:
            raise PreviewError(422)
        if view.get('unavailable'):
            raise PreviewError(503)
        if detail_id is not None and (len(detail_id) > 512 or detail_id not in view['by_id']):
            raise PreviewError(404)
        summaries = [self.summary(row, view['digest']) for row in view['rows']]
        detail = {**view['by_id'][detail_id], 'preview_view_digest': view['digest']} if detail_id else None
        return SelectedCatalogue(view['document'], key, summaries, detail, view['counts'])

    def points(self, rows):
        """Do not turn display anchors into a transport coverage assertion."""
        return {}


class SelectedCatalogue(Preview):
    """Expose the existing preview operations for exactly one request's selection."""
    def __init__(self, document, key, summaries=None, detail=None, counts=None):
        """Retain the immutable projection and selected allowlist key."""
        self.document, self.key = document, key
        self.summaries = summaries if summaries is not None else document['rows']
        self.detail = detail
        self.counts = counts if counts is not None else document['counts']

    def read(self, operation, **params):
        """GET one fixed legacy public route; reject redirects and upstream errors."""
        if operation not in {'services', 'categories', 'taxonomy', 'languages', 'areas', 'category-translations'}:
            raise PreviewError(404)
        connection = http.client.HTTPConnection('127.0.0.1', 4348, timeout=15)
        try:
            connection.request('GET', '/api/public/' + operation + ('?' + urlencode(params) if params else ''),
                               headers={'Accept': 'application/json'})
            response = connection.getresponse()
            if response.status != 200:
                raise PreviewError(503)
            return json.loads(response.read())
        except (OSError, ValueError, http.client.HTTPException):
            raise PreviewError(503) from None
        finally:
            connection.close()

    def preview_services(self, selection: PreviewSelection, rows):
        """Return logical cards, including unplaced ones, without choosing an anchor."""
        if selection.area_id != 1:
            raise PreviewError(404)
        if self.key == 'legacy':
            return self.read('services', area_id=1, language=selection.language, limit=selection.limit)
        return [self.detail] if self.detail is not None else self.summaries[:selection.limit]

    def preview_categories(self, rows):
        """Read categories from the selected catalogue only."""
        return self.read('categories') if self.key == 'legacy' else self.document['categories']

    def preview_taxonomy(self):
        """Read the selected vocabulary; proposed mapping targets are never adopted."""
        return self.read('taxonomy') if self.key == 'legacy' else self.document['taxonomy']

    def preview_languages(self):
        """Keep the existing interface languages independent of source languages."""
        return self.read('languages') if self.key == 'legacy' else super().preview_languages()

    def preview_areas(self):
        """Reuse the existing explicit territory frame, without geographic inference."""
        return self.read('areas') if self.key == 'legacy' else super().preview_areas()

    def category_translations(self):
        """Return only translations belonging to the selected catalogue."""
        return self.read('category-translations') if self.key == 'legacy' else []

    def source_coverage(self, rows):
        """Expose display counts, distinctly from source acquisition completeness."""
        return {'status': 'local-display-only', 'catalogue': self.key,
                'counts': self.counts if self.key != 'legacy' else None}

    def debug_sources(self, rows):
        """Do not apply the legacy source parser to display rows."""
        return []

    def debug_source_positions(self, source, rows):
        """Leave source-position inspection in the provenance-linked Community view."""
        raise PreviewError(404)

    def review_overlaps(self, tiers, rows):
        """Do not rerun an unrelated historical matcher on provisional display rows."""
        return {'pairs': [], 'count': 0, 'groups': 0, 'groups_over_two_sources': 0,
                'note': 'Analisi e decisioni restano nella preparazione Community.'}


class LocalAddressCatalogue:
    """Reuse only the current app's three read-only address POST operations on loopback.

    This is distinct from the service catalogue's GET reader. Existing route models
    validate each request;4348 performs the same contract validation. No DSN,
    geocoder, arbitrary destination, redirect, canonical write or source mutation.
    """
    def suggest(self, **values):
        """Forward the existing bounded suggestion payload unchanged."""
        return self._read('suggest', values)

    def address(self, **values):
        """Compose only an explicitly selected pinned street/civic."""
        return self._read('address', values)

    def map_point(self, **values):
        """Return the existing attributed map reference, never a service geometry."""
        return self._read('map-point', values)

    def _read(self, operation, values):
        """POST a fixed read operation with existing16KiB input limits and safe errors."""
        if operation not in {'suggest', 'address', 'map-point'}:
            raise Failure(422, 'invalid_request')
        try:
            payload = json.dumps(values, ensure_ascii=False, allow_nan=False).encode('utf-8')
        except (ValueError, TypeError):
            raise Failure(422, 'invalid_request') from None
        if len(payload) > 16384:
            raise Failure(422, 'invalid_request')
        connection = http.client.HTTPConnection('127.0.0.1', 4348, timeout=15)
        try:
            connection.request('POST', '/api/address-catalog/v1/' + operation, body=payload,
                               headers={'Content-Type': 'application/json', 'Accept': 'application/json'})
            response = connection.getresponse()
            if response.status != 200:
                code = {404:'street_not_found', 409:'snapshot_changed', 422:'invalid_request'}
                raise Failure(response.status if response.status in code else 503,
                              code.get(response.status, 'catalogue_unavailable'))
            body = response.read(2 * 1024 * 1024 + 1)
            if len(body) > 2 * 1024 * 1024:
                raise ValueError('Oversized address response')
            result = json.loads(body, object_pairs_hook=unique_object, parse_constant=reject_constant)
            if not isinstance(result, dict):
                raise ValueError('Unexpected address response')
            return result
        except (OSError, ValueError, UnicodeError, http.client.HTTPException):
            raise Failure(503, 'catalogue_unavailable') from None
        finally:
            connection.close()
