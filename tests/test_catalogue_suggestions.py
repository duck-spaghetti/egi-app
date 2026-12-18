"""Verify scoped selection lifetime, intentional typeahead and obsolete-query cancellation."""
import asyncio
import unittest
from uuid import uuid4

from app.backend.geocoding import Candidate
from app.backend.geocoding.anncsu import Anncsu
from app.backend.geocoding.catalogue_suggestions import CatalogueSuggestions
from app.backend.geocoding.policy import AutocompleteRequest
from tests.test_geocoder_autocomplete import SuggestionsProvider


class LocalCatalogue:
    """Return address-only local suggestions without geocoding a point."""

    def __init__(self):
        """Count local reads so priority over external calls is observable."""
        self.calls = 0

    def suggest(self,**values):
        """Supply the actual catalogue response shape, with a pinned snapshot."""
        self.calls += 1
        return dict(snapshot_id='fixture-snapshot',suggestions=[dict(kind='civic',street_id='123',snapshot_id='fixture-snapshot',
            address=dict(street='Via Roma',civic='12',city='Roma',country='IT',
                         formatted_address='Via Roma 12, Roma',municipality_code='058091'))])


class CatalogueSuggestionsTests(unittest.IsolatedAsyncioTestCase):
    """Exercise the shared state owner, independent of HTTP/session fixture plumbing."""

    def setUp(self):
        """Create one scoped input and a deliberately controllable expiry clock."""
        self.now = 100.0
        self.runtime = CatalogueSuggestions(clock=lambda:self.now)
        self.context = dict(preparation_id=str(uuid4()),item_id=str(uuid4()),item_version_id=str(uuid4()))
        self.input = str(uuid4())
        self.request = AutocompleteRequest('Via Roma',city='Roma')
        self.provider = SuggestionsProvider((Candidate('external',41.9,12.5,'Roma','Via Roma 12',precision='building'),))

    async def suggest(self,revision=1,*,external=False,providers=None,input_id=None):
        """Use a genuine explicit context flag and the stable server-owned provider set."""
        return await self.runtime.suggest('scope',self.context,input_id or self.input,revision,self.request,
            [self.provider] if providers is None else providers,external=external)

    async def test_local_first_and_external_requires_explicit_enablement(self):
        """Typing does not contact an external provider when disabled or locally answered."""
        result = await self.suggest()
        self.assertEqual((result['suggestions'],self.provider.calls),([],0))
        local = LocalCatalogue()
        result = await self.suggest(2,external=True,providers=[Anncsu(local),self.provider])
        self.assertEqual(result['suggestions'][0]['source'],'anncsu')
        self.assertEqual((local.calls,self.provider.calls),(1,0))
        result = await self.suggest(3,external=True)
        self.assertEqual(self.provider.calls,1)
        self.assertEqual(result['suggestions'][0]['address']['civic'],'12')

    async def test_retries_and_foreign_expired_or_changed_selections(self):
        """A selection cannot cross an item, input revision, version, question or plan."""
        result = await self.suggest(external=True)
        self.assertEqual(await self.suggest(external=True),result)
        self.assertEqual(self.provider.calls,1)
        chosen = result['suggestions'][0]
        ref = dict(input_id=self.input,revision=1,id=chosen['id'])
        self.assertEqual(self.runtime.selected('scope',self.context,ref,chosen['address'],[self.provider],20),chosen)
        for scope,context,selection,address,providers in (
            ('foreign',self.context,ref,chosen['address'],[self.provider]),
            ('scope',{**self.context,'item_id':str(uuid4())},ref,chosen['address'],[self.provider]),
            ('scope',{**self.context,'item_version_id':str(uuid4())},ref,chosen['address'],[self.provider]),
            ('scope',self.context,{**ref,'revision':2},chosen['address'],[self.provider]),
            ('scope',self.context,ref,{**chosen['address'],'civic':'99'},[self.provider]),
            ('scope',self.context,ref,chosen['address'],[])):
            with self.assertRaises(ValueError):
                self.runtime.selected(scope,context,selection,address,providers,20)
        self.now += 301
        with self.assertRaises(ValueError):
            self.runtime.selected('scope',self.context,ref,chosen['address'],[self.provider],20)

    async def test_newer_revision_cancels_running_work_and_old_selection(self):
        """Superseded provider work is cancelled before a fresh query becomes selectable."""
        self.provider.delay = .02
        first = asyncio.create_task(self.suggest(1,external=True))
        while not self.provider.active:
            await asyncio.sleep(.001)
        second = await self.suggest(2,external=True)
        self.assertEqual((await first)['outcome'],'cancelled')
        self.assertEqual((self.provider.cancelled,self.provider.peak,self.provider.active),(1,1,0))
        self.assertEqual((await self.suggest(1,external=True))['outcome'],'cancelled')
        self.assertEqual(second['revision'],2)
        self.assertEqual(self.provider.calls,2)

    async def test_capacity_is_bounded_without_starting_an_untracked_call(self):
        """Full in-flight capacity refuses another input before a provider is called."""
        self.runtime = CatalogueSuggestions(capacity=1)
        self.provider.delay = .02
        first = asyncio.create_task(self.suggest(external=True))
        while not self.provider.active:
            await asyncio.sleep(.001)
        refused = await self.suggest(external=True,input_id=str(uuid4()))
        self.assertEqual((refused['outcome'],self.provider.calls,len(self.runtime.entries)),('deferred',1,1))
        await first

    async def test_disabled_sources_and_short_queries_never_become_empty_searches(self):
        """Keep disabled capability distinct from a real empty result, with no policy bypass."""
        from app.backend.geocoding.policy import PolicyProvider
        local = LocalCatalogue()
        disabled = PolicyProvider(Anncsu(local),('search',),configured=False)
        self.provider.configured = False
        result = await self.suggest(external=True,providers=[disabled,self.provider])
        self.assertEqual((result['outcome'],self.provider.calls,local.calls),('disabled',0,0))
        self.request = AutocompleteRequest('!!!',city='Roma')
        result = await self.suggest(2,external=True,providers=[Anncsu(local)])
        self.assertEqual(result['attempts'],[dict(code='query_too_short')])
        self.assertEqual(local.calls,0)

    async def test_local_failure_does_not_activate_external_fallback(self):
        """An unavailable catalogue stays an error rather than triggering another disclosure."""
        from app.backend.http import Failure

        class Unavailable(LocalCatalogue):
            """Represent the actual safe AddressCatalog failure boundary."""

            def suggest(self,**values):
                """Fail before any address-only suggestion can be selected."""
                raise Failure(503,'catalogue_unavailable')

        result = await self.suggest(external=True,providers=[Anncsu(Unavailable()),self.provider])
        self.assertEqual((result['outcome'],self.provider.calls),('failed',0))

    async def test_failed_prior_task_does_not_poison_a_new_explicit_revision(self):
        """A fresh query can recover after a rejected snapshot, without an implicit retry."""
        class Changing(LocalCatalogue):
            """Supply one inconsistent snapshot and then a valid intentional result."""

            inconsistent = True

            def suggest(self,**values):
                """Invalidate only the first provider response's snapshot binding."""
                result=super().suggest(**values)
                if self.inconsistent:
                    result['snapshot_id']='different'
                return result

        local=Changing();providers=[Anncsu(local),self.provider]
        with self.assertRaises(ValueError):
            await self.suggest(external=True,providers=providers)
        self.assertEqual((local.calls,self.provider.calls),(1,0))
        local.inconsistent=False
        result=await self.suggest(2,external=True,providers=providers)
        self.assertEqual((result['outcome'],local.calls,self.provider.calls),('found',2,0))

    async def test_target_selections_do_not_share_choices_or_split_provider_quota_scope(self):
        """Identical addresses on different owned targets need separate explicit selections."""
        scopes=[]
        original=self.provider.autocomplete
        async def observed(request,deadline,scope):
            """Capture the real provider quota identity independently of selection targets."""
            scopes.append(scope)
            return await original(request,deadline,scope)
        self.provider.autocomplete=observed
        targets=[str(uuid4())+':'+str(uuid4()) for _ in range(2)]
        replies=[await self.runtime.suggest('scope',self.context,self.input,1,self.request,
            [self.provider],external=True,target=target) for target in targets]
        choices=[reply['suggestions'][0] for reply in replies]
        refs=[dict(input_id=self.input,revision=1,id=choice['id']) for choice in choices]
        self.assertNotEqual(choices[0]['id'],choices[1]['id'])
        self.assertEqual((self.provider.calls,scopes),(2,['scope','scope']))
        for index in range(2):
            self.assertEqual(self.runtime.selected('scope',self.context,refs[index],choices[index]['address'],
                [self.provider],20,target=targets[index]),choices[index])
            for foreign in (targets[1-index],None,targets[index]+':changed-version'):
                with self.assertRaises(ValueError):
                    self.runtime.selected('scope',self.context,refs[index],choices[index]['address'],
                        [self.provider],20,target=foreign)
        for target in ('',[], 'x'*257):
            with self.assertRaises(ValueError):
                await self.runtime.suggest('scope',self.context,self.input,2,self.request,[self.provider],external=True,target=target)
        self.assertEqual(self.provider.calls,2)
