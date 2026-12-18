"""Seed real synthetic AC12 choices through B115/A095 in a caller-owned transaction.

No lifecycle, session bootstrap, provider call or publication is performed here.
The caller supplies an isolated fixture connection with an already verified B101
geography mutation context for the exact preparation/item, and owns commit/rollback.
"""
from uuid import uuid4

from psycopg.types.json import Jsonb


def seed_colocated_sites(db,preparation_id,item_id):
    """Create three owned sites and explicit manual approximations, returning real projections."""
    def value(expression,parameters=()):
        """Read one authoritative internal operation on the supplied transaction."""
        return db.execute('SELECT editorial.'+expression,parameters).fetchone()[0]

    public_before=db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall()
    records=[]
    for address,precision in [('Via dei Servizi SNC','street'),('Viale delle Attivita SNC','street'),('Piazzetta dei Servizi','square')]:
        current=value('read_preparation_sites(%s,%s)',(preparation_id,item_id))
        binding=str(uuid4())
        value('save_preparation_sites(%s,%s,%s,%s,%s,%s)',(preparation_id,item_id,current['item_version_id'],
            Jsonb([dict(op='add',binding_id=binding,address=address,specific=dict(directions='Indicazioni sintetiche AC12: '+address))]),
            'Explicit isolated AC12 site without an inherited point',uuid4()))
        snapshot=value('read_geographic_site(%s,%s,%s)',(preparation_id,item_id,binding))
        resolved=snapshot['context']
        context={key:resolved[key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')}
        context.update(mode='compare',purpose='comparison')
        review=value('start_geographic_site_review(%s,%s,%s,%s,%s)',(Jsonb(context),Jsonb(snapshot['expected_heads']),
            Jsonb(dict(literal=address,normalized=dict(country='IT',municipality='Roma'))),
            Jsonb(dict(providers=['controlled'],policy_version='synthetic-ac12-manual/1')),uuid4()))
        impact=value('read_preparation_site_impact(%s,%s,%s,%s,%s,%s,%s)',
            tuple(review[key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id'))+('single',))
        decision=dict(action='manual',scope='single',note='Explicit synthetic AC12 comparison; not a provider or civic verification',
            verify=False,point=dict(latitude=41.91,longitude=12.51),precision=precision,
            method='Explicit synthetic approximate place',useful=True,directions='Consultare le indicazioni della sede '+address)
        receipt=value('decide_geographic_site_review(%s,%s,%s,%s,%s)',
            (review['review_id'],Jsonb(review['expected_heads']),Jsonb(impact),Jsonb(decision),uuid4()))
        records.append(dict(binding_id=binding,address=address,precision=precision,review_id=review['review_id'],
            decision_id=receipt['decision_id'],receipt=receipt['application']))
    for record in records:
        record['projection']=value('read_geographic_site(%s,%s,%s)',(preparation_id,item_id,record['binding_id']))
    public_after=db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall()
    if public_before!=public_after:
        raise AssertionError('AC12 seed changed published heads')
    return dict(schema_version=1,synthetic=True,preparation_id=str(preparation_id),item_id=str(item_id),
        sites=records,provider_calls=0,public_unchanged=True)
