/** "Lavora su" keeps the current context section and groups the authorized contexts. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {contextHref, contextGroups, contextCards, reportCountLabel} = await environment({document: undefined}).load('features/community/context-picker.js');
  const at = href => ({href});
  assert.equal(contextHref('p-2', at('http://x/community/consulta?vista=enti&formato=tabella&q=mensa&preparation=p-1')),
    '/community/consulta?vista=enti&formato=tabella&preparation=p-2', 'same section and view, search dropped');
  assert.equal(contextHref('p-2', at('http://x/community/storico?preparation=p-1&page=4')), '/community/storico?preparation=p-2');
  assert.equal(contextHref('p 2', at('http://x/community/acquisizioni')), '/community/preparazioni/p%202', 'general pages open the overview');
  const groups = contextGroups({items: [
    {mode: 'published', label: 'Catalogo pubblicato', readiness: {available: false, reason: 'publication_policy_unavailable'}, scope_counts: {services_total: 0}},
    {mode: 'published', label: 'Pubblicato · A', readiness: {available: true}, scope_counts: {services_total: 0}},
    {mode: 'trial', label: 'Prova · Roma', preparation_id: 'p-1', scope_counts: {services_total: 1785, active_proposals: 16}},
    {mode: 'trial', label: 'Prova · senza id', preparation_id: null},
  ], library_only_entries: [{preparation_id: 'p-old', label: 'Vecchia'}]});
  assert.deepEqual([...groups.catalogues.map(c => c.reason)], ['Pubblicazione non ancora disponibile', 'Nessun servizio pubblicato']);
  assert.deepEqual(JSON.parse(JSON.stringify(groups.preparations)), [{id: 'p-1', label: 'Roma', meta: (1785).toLocaleString('it-IT') + ' schede · 16 proposte attive'}]);
  assert.equal(groups.archived[0].id, 'p-old');
  assert.equal(JSON.stringify(contextGroups({})), JSON.stringify({catalogues: [], preparations: [], archived: []}));
  assert.equal(reportCountLabel({open: 0, total: 4}), null, 'no badge without open reports');
  assert.equal(reportCountLabel(null), null);
  assert.equal(reportCountLabel({open: 1}).title, '1 segnalazione aperta');
  const cards = contextCards(groups, {'p-1': {open: 2}});
  assert.equal((cards.match(/aria-disabled/g) || []).length, 2, 'catalogues are not links');
  assert.deepEqual([...cards.matchAll(/<h2>([^<]+)/g)].map(m => m[1]), ['Cataloghi', 'Preparazioni', 'Archivio']);
  assert.ok(cards.includes('href="/community/preparazioni/p-1"') && cards.includes('2 segnalazioni aperte'));
  assert.ok(cards.includes('href="/community/preparazioni/p-old"'));
  assert.equal(contextCards(contextGroups({})), '');
  console.log('PASS: context section kept, overview fallback, catalogues unavailable with reason, archive separate');
})().catch(error => { console.error(error); process.exit(1); });
