"""Verify the Map field-reference HTTP boundary on an explicitly owned SQL fixture."""
import json
import os
import time
import statistics
import subprocess
import sys
from pathlib import Path
import unittest
import psycopg
import test_map_projection_http_native as projection

PID = projection.PID
ITEM = '99100000-0000-0000-0000-000000000020'
DSN = os.getenv('EGI_MAP_FIELD_EVIDENCE_TEST_DSN')
CONTRACT_DATABASE = os.getenv('EGI_MAP_CONTRACT_DATABASE')


def exercise_field_evidence(test, connections):
    """Use production B101 and catalogue routes, rejecting non-owned or TCP targets."""
    with connections() as db:
        name, tcp = db.execute('SELECT current_database(),inet_server_addr()').fetchone()
        test.assertTrue(name.startswith('egi_lane_b_preview'))
        test.assertIsNone(tcp)
        before = db.execute('SELECT (SELECT count(*) FROM governance.entity_revisions),(SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.private_item_reports)').fetchone()
    owner = projection.MapProjectionHTTPTests('test_build_reuse_blocks_two_tabs_and_no_editorial_writes')
    try:
        app, sessions, client = owner.application('10000000-0000-0000-0000-000000000001', connections)
        bootstrap = client.get('/bootstrap').json()
        headers = {'x-egi-local-catalogue': 'trial/'+PID, 'x-egi-catalogue-snapshot': json.dumps(bootstrap['snapshot'])}
        detail = client.get('/api/community/catalogo/'+ITEM, headers=headers)
        test.assertEqual(detail.status_code, 200, detail.text)
        # Compare the shared browser fixture's consumed fields with the real HTTP DTO.
        corpus = json.loads((Path(__file__).parent / 'fixtures/map_contracts.json').read_text())
        item = detail.json()['item']
        example = corpus['catalogue_rows'][0]
        test.assertEqual(detail.json()['schema_version'], example['schema_version'])
        test.assertEqual(detail.json()['row_schema_version'], example['row_schema_version'])
        test.assertEqual(item['id'], item['item_id'])
        for value in (item['item_id'], item['item_version_id']):
            from uuid import UUID
            test.assertEqual(str(UUID(value)), value)
        test.assertIsInstance(item['places'], list)
        for place in item['places']:
            for field in ('binding_id', 'site_id', 'site_namespace'):
                test.assertIsInstance(place[field], type(example['places'][0][field]))
        version = detail.json()['item']['item_version_id']
        binding = detail.json()['item']['places'][0]['binding_id']
        path = '/api/community/catalogo/'+ITEM+'/fonti'
        compact = client.get(path, params={'version': version, 'binding': binding}, headers=headers)
        test.assertEqual(compact.status_code, 200, compact.text)
        test.assertEqual(compact.headers['cache-control'], 'no-store')
        refs = compact.json()['references']
        sample = corpus['reference_fields']
        reference_shape = set(sample) - {'date', 'source_url'}
        for ref in refs:
            test.assertTrue(reference_shape <= ref.keys())
            test.assertRegex(ref['id'], r'^[0-9a-f]{64}$')
            test.assertEqual(ref['field_key'].split('/')[-1], ref['field'])
            test.assertIn(ref['availability'], ('available', 'fragment_unavailable'))
            test.assertIn(ref['relation'], ('supporting', 'context'))
            test.assertIsInstance(ref['source_name'], str)
            test.assertIsInstance(ref['source_id'], str)
            test.assertEqual(ref['kind'] == 'alternative', ref['relation'] == 'context')
        test.assertEqual({row['field'] for row in refs}, {'description'})
        test.assertEqual({row['kind'] for row in refs}, {'assertion', 'interpretation', 'alternative'})
        test.assertTrue(all('quote' not in row for row in refs))
        reference = next(row for row in refs if row['kind'] == 'assertion')
        fragment = client.get(path, params={'version': version, 'binding': binding, 'reference': reference['id']}, headers=headers)
        test.assertEqual(fragment.status_code, 200, fragment.text)
        quote = next(case['value'] for case in corpus['quotes'] if case['id'] == 'native-literal')
        test.assertEqual(fragment.json()['reference']['quote'], quote)
        test.assertEqual(fragment.json()['reference']['id'], reference['id'])
        test.assertNotIn('private_note', fragment.text)
        stale = client.get(path, params={'version': 'ffffffff-ffff-ffff-ffff-ffffffffffff', 'binding': binding}, headers=headers)
        test.assertEqual(stale.status_code, 409)
        foreign = client.get(path, params={'version': version, 'binding': 'ffffffff-ffff-ffff-ffff-ffffffffffff'}, headers=headers)
        test.assertEqual(foreign.status_code, 404)
        invalid = client.get(path, params={'version': version, 'reference': 'invalid'}, headers=headers)
        test.assertEqual(invalid.status_code, 422)
        unknown = client.get(path, params={'version': version, 'binding': binding, 'reference': '0'*64}, headers=headers)
        test.assertEqual(unknown.status_code, 404)
        if os.getenv('EGI_MAP_EVIDENCE_PERFORMANCE') == '1':
            samples={name:[] for name in ('detail','detail_and_compact','fragment')}
            for _ in range(25):
                for name in samples:
                    start=time.perf_counter()
                    if name in ('detail','detail_and_compact'):
                        test.assertEqual(client.get('/api/community/catalogo/'+ITEM,headers=headers).status_code,200)
                    if name=='detail_and_compact':test.assertEqual(client.get(path,params={'version':version,'binding':binding},headers=headers).status_code,200)
                    if name=='fragment':test.assertEqual(client.get(path,params={'version':version,'binding':binding,'reference':reference['id']},headers=headers).status_code,200)
                    samples[name].append((time.perf_counter()-start)*1000)
            result={name:{'median_ms':round(statistics.median(values),3),'p95_ms':round(sorted(values)[23],3)} for name,values in samples.items()}
            result.update(samples=25,environment='Apple M4; owned PostgreSQL18 Unix socket; Python3.13 TestClient; sequential requests; no browser/GPU/phone claim',baseline='Unchanged detail read alone represents prior workflow; detail+compact adds the new authorized reference read on identical card content.')
            Path('/private/tmp/egi-map-c06-reference-performance.json').write_text(json.dumps(result,indent=2))
        client.cookies.clear()
        test.assertEqual(client.get(path, params={'version': version}, headers=headers).status_code, 401)
        with connections() as db:
            after = db.execute('SELECT (SELECT count(*) FROM governance.entity_revisions),(SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.private_item_reports)').fetchone()
        test.assertEqual(before, after)
    finally:
        owner.doCleanups()


@unittest.skipUnless(DSN or CONTRACT_DATABASE, 'requires an explicitly owned field-evidence SQL fixture')
class MapFieldEvidenceHTTPTests(unittest.TestCase):
    """Keep standalone invocation subject to the same owned-target guard."""

    def test_exact_card_sources_and_nonmutating_reads(self):
        """Exercise real SQL through production cookie, version and bounded read transport."""
        if DSN:
            exercise_field_evidence(self, lambda: psycopg.connect(DSN))
            return
        # The provider fixture owns the exact retained field/source records and calls
        # exercise_field_evidence through its real SQL-to-HTTP consumer boundary.
        root = Path(__file__).resolve().parents[1]
        result = subprocess.run([sys.executable, '-B', str(root/'checks/map_native_contract.py'),
            '--database', CONTRACT_DATABASE], cwd=root, capture_output=True, text=True, timeout=180)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
