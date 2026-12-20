/** Moderation queue groups open items by service, entity or place, and the menu counts them. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const env = environment({document: undefined});
  const {groupQueue, queueMarkup, dayLabel} = await env.load('features/community/moderation-queue.js');
  const {moderationCountLabel} = await env.load('features/community/context-picker.js');
  const payload = {
    services: {
      's-1': {name: 'Mensa serale', organization: "Sant'Egidio", address: 'Via Uno 1', places: [{key: 'p-1', name: 'Centro Uno', address: 'Via Uno 1'}]},
      's-2': {name: 'Ascolto', organization: "Sant'Egidio", address: 'Via Uno 1', places: [{key: 'p-1', name: 'Centro Uno', address: 'Via Uno 1'}, {key: 'p-2', name: 'Centro Due', address: 'Via Due 2'}]},
      's-3': {name: 'Biblioteca <zona>', organization: '', address: '', places: []},
    },
    items: [
      {kind: 'agent', id: 'f-1', service: 's-1', title: 'Orari', producer: 'Astra', at: '2026-12-16T10:00:00Z', priority: 'high'},
      {kind: 'agent', id: 'f-2', service: 's-1', title: 'Costi', producer: 'Astra', at: '2026-12-16T10:00:00Z'},
      {kind: 'report', id: 'r-1', service: 's-2', title: 'Chiuso il lunedì', producer: 'Segnalazione privata', at: '2026-12-18T10:00:00Z'},
      {kind: 'agent', id: 'f-3', service: 's-3', title: 'Nome', producer: 'Astra'},
      {kind: 'agent', id: 'f-x', service: 'missing', title: 'Fuori contesto'},
    ],
  };
  const plain = groups => JSON.parse(JSON.stringify(groups.map(g => [g.title, g.count, g.services.map(s => s.title)])));
  assert.deepEqual(plain(groupQueue(payload, 'service')), [
    ['Ascolto', 1, ['Ascolto']], ['Biblioteca <zona>', 1, ['Biblioteca <zona>']], ['Mensa serale', 2, ['Mensa serale']]],
    'one group per service, alphabetical, items of unknown cards left out');
  assert.deepEqual(plain(groupQueue(payload, 'organization')), [
    ['Biblioteca <zona>', 1, ['Biblioteca <zona>']], ["Sant'Egidio", 3, ['Ascolto', 'Mensa serale']]],
    'entities gather their services; an unnamed entity falls back to the service');
  assert.deepEqual(plain(groupQueue(payload, 'address')), [
    ['Centro Due', 1, ['Ascolto']], ['Centro Uno', 3, ['Ascolto', 'Mensa serale']], ['Senza indirizzo', 1, ['Biblioteca <zona>']]],
    'a service at two places appears under both');
  assert.deepEqual(plain(groupQueue(payload, 'service', 'report')), [['Ascolto', 1, ['Ascolto']]], 'kind filter');
  assert.deepEqual(plain(groupQueue(payload, 'organization', 'all', 'mensa')), [["Sant'Egidio", 3, ['Ascolto', 'Mensa serale']]],
    'search matches a group or one of its services');
  assert.equal(groupQueue(null).length, 0);

  const html = queueMarkup(groupQueue(payload, 'organization'), 'organization', 'f-1');
  assert.ok(html.includes('Biblioteca &lt;zona&gt;') && !html.includes('<zona>'), 'names are escaped');
  assert.equal((html.match(/aria-current="true"/g) || []).length, 1, 'the open item is marked');
  assert.ok(html.includes('<p class="mq-service">Mensa serale</p>'), 'entity groups name their services');
  assert.ok(!queueMarkup(groupQueue(payload, 'service'), 'service', null).includes('class="mq-service"'), 'service groups do not repeat the name');
  assert.ok(html.includes('Priorità alta') && html.includes('Segnalazione'));
  assert.match(queueMarkup([], 'service'), /Niente da valutare/);
  assert.equal(dayLabel(''), '');
  assert.equal(dayLabel('nope'), '');

  assert.equal(moderationCountLabel({items: []}), null, 'no badge for an empty queue');
  assert.equal(moderationCountLabel(null), null);
  assert.deepEqual(JSON.parse(JSON.stringify(moderationCountLabel({items: [{}]}))), {text: '1', title: '1 segnalazione da valutare'});
  console.log('PASS moderation queue');
})().catch(error => { console.error(error); process.exit(1); });
