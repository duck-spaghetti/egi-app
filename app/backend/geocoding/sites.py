"""Keep the explicit B-owned site/version fence separate from address and quota data.

SiteTarget carries the six UUIDs required by B115 resolution and writing. It
creates no identity, chooses no first site, and grants no database capability.
The verified provider still owns membership, history and concurrency checks.
"""
from collections.abc import Mapping
from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class SiteTarget:
    """Represent one explicitly selected binding with all expected B versions."""

    preparation_id: UUID
    item_id: UUID
    item_version_id: UUID
    binding_id: UUID
    binding_version_id: UUID
    site_version_id: UUID

    @classmethod
    def from_context(cls,context):
        """Normalize the agreed UUID fence; missing selection never means first site."""
        names=('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')
        if not isinstance(context,Mapping):
            raise ValueError('explicit geographic site target required')
        try:
            return cls(*(UUID(str(context[name])) for name in names))
        except (KeyError,ValueError,TypeError,AttributeError) as error:
            raise ValueError('explicit geographic site target required') from error

    @property
    def parameters(self):
        """Bind the exact reviewed resolver/writer argument order without SQL fragments."""
        return (self.preparation_id,self.item_id,self.item_version_id,self.binding_id,
                self.binding_version_id,self.site_version_id)

    @property
    def selection_target(self):
        """Partition expiring selections while keeping the provider quota scope intact."""
        return ':'.join(str(value) for value in (self.binding_id,self.binding_version_id,self.site_version_id))
