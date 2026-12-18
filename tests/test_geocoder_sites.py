"""Verify explicit target/version identity independently of B115 database delivery."""
from dataclasses import FrozenInstanceError
import unittest
from uuid import uuid4

from app.backend.geocoding.sites import SiteTarget


class SiteTargetTests(unittest.TestCase):
    """Keep selected bindings distinct even when physical site or coordinates coincide."""

    def setUp(self):
        """Create the six explicit identities required by the agreed B resolver."""
        self.context={name:str(uuid4()) for name in ('preparation_id','item_id','item_version_id',
            'binding_id','binding_version_id','site_version_id')}

    def test_explicit_fence_normalizes_without_selecting_a_primary(self):
        """Extra presentation facts cannot alter the resolver fence or chosen binding."""
        target=SiteTarget.from_context({**self.context,'sites':[{'binding_id':str(uuid4())}],
            'latitude':41.9,'longitude':12.5})
        self.assertEqual(tuple(str(value) for value in target.parameters),tuple(self.context.values()))
        with self.assertRaises(FrozenInstanceError):
            target.binding_id=uuid4()

    def test_missing_or_malformed_selection_never_falls_back(self):
        """Every expected version and the explicit binding are mandatory."""
        for name in self.context:
            incomplete={key:value for key,value in self.context.items() if key!=name}
            for context in (incomplete,{**self.context,name:None},{**self.context,name:'first'}):
                with self.subTest(field=name),self.assertRaises(ValueError):
                    SiteTarget.from_context(context)

    def test_shared_location_does_not_share_target_receipts(self):
        """Distinct bindings to one physical site still have distinct selection identities."""
        selected=SiteTarget.from_context(self.context)
        other=SiteTarget.from_context({**self.context,'binding_id':str(uuid4())})
        self.assertNotEqual(selected.selection_target,other.selection_target)
        for key in ('binding_version_id','site_version_id'):
            changed=SiteTarget.from_context({**self.context,key:str(uuid4())})
            self.assertNotEqual(selected.selection_target,changed.selection_target)
        # The item version is an additional global fence, validated separately
        # by B and the selection runtime; it never replaces binding/site versions.
        changed=SiteTarget.from_context({**self.context,'item_version_id':str(uuid4())})
        self.assertNotEqual(selected.parameters,changed.parameters)
        self.assertEqual(selected.selection_target,changed.selection_target)
