"""Public references and classifications after changing a single draft value."""
import unittest

from app.backend.api.community.citations import retained
from app.backend.api.community.local import public_card


class CommunityProjection(unittest.TestCase):
    """Ensure editorial changes cannot silently broaden or recite private facts."""

    def test_exact_row(self):
        """Another contact can change without cancelling this row's citation."""
        row = dict(value='123', channel='phone')
        assertion = dict(field='contacts',component=dict(row=row))
        before = dict(contacts=[row,dict(value='456')])
        self.assertTrue(retained(assertion,before,dict(contacts=[row,dict(value='789')])))
        self.assertFalse(retained(assertion,before,dict(contacts=[row,row])))
        self.assertFalse(retained(assertion,before,dict(contacts=[])))

    def test_published_projection(self):
        """Use public URLs only, the new primary need and the exact requirement scope."""
        source = dict(name='Source',url='https://example.org')
        old = dict(channel='phone',value='123',evidence=[dict(source='Source',text='PRIVATE')])
        original = dict(name='One',category=dict(code='a'),needs=['a'],
                        r2_detail=dict(sources=[source],contacts=[old]))
        edits = dict(contacts=[old,dict(channel='phone',value='456',evidence=old['evidence'])],
                     prestations=[dict(category='b',label='Test')],
                     conditions=[dict(scope='activity',combination='any',text='Test')])
        card = public_card('1',original,dict(edits=edits),None,None,None,{},[dict(code='b')])
        self.assertEqual(card['needs'], ['b'])
        self.assertEqual(card['category']['code'], 'b')
        detail = card['r2_detail']
        self.assertEqual(detail['conditions'][0]['combination'], 'any')
        self.assertEqual(detail['contacts'][0]['evidence'][0]['url'],source['url'])
        self.assertFalse(detail['contacts'][1]['evidence'])
        self.assertNotIn('PRIVATE',str(card))

    def test_distinct_source_and_proof(self):
        """Resolve the source of each accepted claim, never its private quote ID."""
        source = dict(name='Original',url='https://original.example.org')
        row = dict(channel='phone',value='123')
        proofs = [dict(id='quote',source_id='page',text='PRIVATE'),dict(id='local',source='Original')]
        assertion = dict(field='contacts',component=dict(row=row),supports=proofs)
        link = dict(active=True,integrity='verified',assertion=assertion)
        draft = dict(edits=dict(contacts=[row]),provenance_links=[link])
        original = dict(name='Test',r2_detail=dict(sources=[source]))
        web = dict(page=dict(final_url='https://example.org'))
        card = public_card('1',original,draft,None,None,None,web)
        references = card['r2_detail']['contacts'][0]['evidence']
        self.assertEqual([r['url'] for r in references],['https://example.org',source['url']])
        self.assertNotIn('PRIVATE',str(card))
