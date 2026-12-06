"""Evaluate real civic holdouts in a separately attributed disposable test snapshot.

verify masks one plain numeric source point per sampled street, activates a copied
fixture, then compares installed HTTP estimates with the withheld source points.
Source agreement is not a measurement of ground-truth entrance accuracy.
"""
from collections import Counter
import json
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb


def verify(client, owner, snapshot, output):
    """Measure eligible estimates/refusals and prove a failed refresh preserves reads."""
    cases = owner.execute("""
        WITH eligible AS (
          SELECT *,min(civic_number) OVER(PARTITION BY street_id,civic_number%%2) AS low,
            max(civic_number) OVER(PARTITION BY street_id,civic_number%%2) AS high
          FROM address_catalog.accesses WHERE snapshot_id=%s AND point_m IS NOT NULL AND civic_number IS NOT NULL
        ), chosen AS (
          SELECT DISTINCT ON(street_id) access_id,street_id,civic,longitude,latitude
          FROM eligible WHERE civic_number>low AND civic_number<high
          ORDER BY street_id,md5(access_id)
        ) SELECT * FROM chosen ORDER BY md5(street_id) LIMIT 200
        """, (snapshot,)).fetchall()
    assert len(cases)==200
    identifier=str(uuid4())
    with owner.transaction():
        owner.execute("""INSERT INTO address_catalog.snapshots
          (snapshot_id,release_date,street_receipt,access_receipt,expected_streets,expected_accesses)
          SELECT %s,release_date+1,
            street_receipt||jsonb_build_object('url','https://fixture.invalid/heldout-streets','sha256',repeat('a',64),'release_date',release_date+1),
            access_receipt||jsonb_build_object('url','https://fixture.invalid/heldout-accesses','sha256',repeat('b',64),'release_date',release_date+1),
            expected_streets,expected_accesses FROM address_catalog.snapshots WHERE snapshot_id=%s""",(identifier,snapshot))
        owner.execute("""INSERT INTO address_catalog.streets(snapshot_id,street_id,municipality_code,name,declared_accesses,source_fields)
          SELECT %s,street_id,municipality_code,name,declared_accesses,source_fields
          FROM address_catalog.streets WHERE snapshot_id=%s""",(identifier,snapshot))
        owner.execute("""INSERT INTO address_catalog.accesses(snapshot_id,access_id,street_id,civic,exponent,specificity,metric,snc,longitude,latitude,method,source_fields)
          SELECT %s,access_id,street_id,civic,exponent,specificity,metric,snc,
            CASE WHEN access_id=ANY(%s) THEN NULL ELSE longitude END,
            CASE WHEN access_id=ANY(%s) THEN NULL ELSE latitude END,method,source_fields
          FROM address_catalog.accesses WHERE snapshot_id=%s""",
          (identifier,[row[0] for row in cases],[row[0] for row in cases],snapshot))
        owner.execute('ANALYZE address_catalog.streets; ANALYZE address_catalog.accesses')
        owner.execute('SELECT address_catalog.activate(%s,%s)',(identifier,snapshot))
    outcomes=[]
    for access,street,civic,longitude,latitude in cases:
        body={'street_id':street,'snapshot_id':identifier,'civic':civic}
        default=client.post('/api/address-catalog/v1/address',json=body)
        assert default.status_code==200 and default.json()['point_kind']=='absent'
        response=client.post('/api/address-catalog/v1/address',json={**body,'allow_approximate_coordinates':True})
        assert response.status_code==200
        result=response.json()
        assert result['membership']=='catalogued'
        row={'access_id':access,'street_id':street,'civic':civic,'point_kind':result['point_kind'],
             'diagnoses':result['diagnoses'],'point':result['point']}
        if result['point_kind']=='interpolated_civic':
            point=result['point']
            assert point['anchor_distance_m']<=200 and access not in point['anchor_access_ids']
            row['source_agreement_error_m']=owner.execute("""SELECT public.ST_Distance(
              public.ST_Transform(public.ST_SetSRID(public.ST_MakePoint(%s,%s),6706),7792),
              public.ST_Transform(public.ST_SetSRID(public.ST_MakePoint(%s,%s),6706),7792))""",
              (longitude,latitude,point['longitude'],point['latitude'])).fetchone()[0]
        else:
            assert result['point_kind']=='absent'
            if 'anchors_too_far' in result['diagnoses']:
                distance=owner.execute('''SELECT public.ST_Distance(lo.point_m,hi.point_m)
                  FROM (SELECT point_m FROM address_catalog.accesses WHERE snapshot_id=%s AND street_id=%s
                    AND point_m IS NOT NULL AND civic_number %% 2=%s::bigint %% 2 AND civic_number<%s::bigint
                    ORDER BY civic_number DESC,access_id LIMIT 1) lo
                  CROSS JOIN (SELECT point_m FROM address_catalog.accesses WHERE snapshot_id=%s AND street_id=%s
                    AND point_m IS NOT NULL AND civic_number %% 2=%s::bigint %% 2 AND civic_number>%s::bigint
                    ORDER BY civic_number,access_id LIMIT 1) hi''',
                  (identifier,street,civic,civic,identifier,street,civic,civic)).fetchone()[0]
                assert distance>200
                row['refused_anchor_distance_m']=distance
        outcomes.append(row)
    errors=sorted(row['source_agreement_error_m'] for row in outcomes if 'source_agreement_error_m' in row)
    assert errors,'Real corpus must demonstrate successful interpolation'
    # Invalid staging counts cannot replace the held-out snapshot or change HTTP reads.
    before=client.post('/api/address-catalog/v1/suggest',json={'query':'ostiense'}).json()
    try:
        with owner.transaction():
            receipt={'url':'https://fixture.invalid/failed','sha256':'c'*64,'bytes':1,
                     'retrieved_at':'2026-12-03T00:00:00Z','release_date':'2026-12-03'}
            candidate=owner.execute('SELECT address_catalog.begin_snapshot(%s,%s,%s,1,1)',
                ('2026-12-03',Jsonb(receipt),Jsonb(receipt))).fetchone()[0]['snapshot_id']
            owner.execute('SELECT address_catalog.activate(%s,%s)',(candidate,identifier))
    except psycopg.errors.InvalidParameterValue:
        pass
    else:
        raise AssertionError('Incomplete refresh activated')
    assert client.post('/api/address-catalog/v1/suggest',json={'query':'ostiense'}).json()==before
    report={'sample_size':len(cases),'estimated':len(errors),'refused':len(cases)-len(errors),
      'refusal_reasons':dict(Counter(reason for row in outcomes if row['point_kind']=='absent' for reason in row['diagnoses'])),
      'source_agreement_error_m':{'p50':errors[(len(errors)-1)//2],'p95':errors[__import__('math').ceil(len(errors)*.95)-1],'max':max(errors)},
      'limit_m':200,'snapshot_id':identifier,'failed_refresh_preserved':True,
      'method':'200 distinct streets, deterministic md5 sample, one held-out interior plain civic per street',
      'limitation':'Comparison against ANNCSU withheld source coordinates, not ground-truth entrance accuracy.',
      'cases':outcomes}
    (output/'holdouts.json').write_text(json.dumps(report,indent=2))
    return report
