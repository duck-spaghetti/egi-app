"""Read retained geographic decisions in a new process with no ephemeral selections.

The parent native test supplies its owned socket/session through stdin. This probe
starts no server, writes no geographic act and never enables a live provider.
"""
from contextlib import contextmanager
import json
import sys

import psycopg

from app.backend.geocoding.catalogue_suggestions import CatalogueSuggestions
from app.backend.geocoding.site_reviews import SiteCatalogueGeocoder
from tests.test_geocoder import Provider


def run(config):
    """Assert exact historical records survive a new process and an empty cache."""
    @contextmanager
    def transactions():
        """Verify the existing fixture session for each read in a fresh transaction."""
        with psycopg.connect(config['dsn']) as db:
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,false)',
                (config['instance'],config['session_hash'],config['context']['preparation_id'],config['context']['item_id']))
            yield db

    provider=Provider('controlled')
    runtime=CatalogueSuggestions()
    service=SiteCatalogueGeocoder(transactions,providers=[provider],scope='a095-durable-restart',suggestions=runtime)
    observations=0
    actions=[]
    for row in config['records']:
        retained=service.review(config['context'],row['review_id'])
        assert retained==row['expected'], 'retained proof or receipt changed across process restart'
        assert retained['decision']['decision_id']==row['decision_id']
        assert retained['decision']['action']==row['action']
        observations+=len(retained['observations'])
        actions.append(row['action'])
    assert service.history(config['context'])==config['history'], 'history changed across process restart'
    assert provider.calls==0, 'reading history must not call a provider'
    assert not runtime.entries, 'retained proof must not depend on selection cache'
    return dict(retained_reviews=len(actions),observations=observations,provider_calls=provider.calls,
        ephemeral_entries=len(runtime.entries),actions=actions)


if __name__=='__main__':
    print(json.dumps(run(json.load(sys.stdin))))
