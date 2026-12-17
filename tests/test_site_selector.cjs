/** Site identity stays explicit across missing points and changed provider snapshots. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {siteSelection, siteSelectorMarkup} = await environment().load('features/community/site-selector.js');
  const sites = [{id: 'binding-b', label: '<Scuola>', address: 'Via Giolitti 241/g', geography: {state: 'missing'}},
    {id: 'binding-a', label: 'Sede condivisa', address: 'Via Giolitti 241', geography: {state: 'accepted_approximate', valid: true, banner: 'app. sulla via'}}];
  const before = JSON.stringify(sites);
  assert.equal(siteSelection({sites}).selected, null);
  assert.equal(siteSelection({sites: [sites[0]]}).selected, null, 'one site is still an explicit choice');
  assert.equal(siteSelection({sites, selectedId: 'binding-a'}).selected.id, 'binding-a');
  assert(siteSelection({sites, selectedId: 'removed'}).staleSelection);
  assert.equal(siteSelection({sites: [sites[0], sites[0]]}).availability, 'unavailable');
  const markup = siteSelectorMarkup({sites});
  assert.match(markup, /&lt;Scuola&gt;/);
  assert.match(markup, /2 sedi/);
  assert.doesNotMatch(markup, /data-geography-state/, 'unselected site facts are not presented as current');
  const chosen = siteSelectorMarkup({sites, selectedId: 'binding-b'});
  assert.match(chosen, /Posizione non disponibile/);
  assert.doesNotMatch(chosen, /app\. sulla via/, 'another site cannot lend its accepted geography');
  assert.match(siteSelectorMarkup({sites, selectedId: 'binding-a'}), /app\. sulla via/);
  assert.match(siteSelectorMarkup({sites: []}), /Nessuna sede associata/);
  assert.match(siteSelectorMarkup({sites, availability: 'unavailable'}), /select data-site-select[^>]* disabled/);
  assert.equal(JSON.stringify(sites), before);
  console.log('PASS: explicit site selection, no principal inference, per-site geography, stale/empty/unavailable states');
})().catch(error => {console.error(error); process.exitCode = 1;});
