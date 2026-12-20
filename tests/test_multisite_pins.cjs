/** Shared 2D/3D marker payloads preserve explicit binding choices and distinct namespaces. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {siteMarkers} = await environment().load('features/map/pins.js');
  const category = {slug: 'food', label: 'Cibo'};
  const clone = (id, binding, site, namespace = 'canonical', latitude = 41.9) => ({id, title: 'Servizio ' + id,
    address: 'Indirizzo condiviso', latitude, longitude: 12.5, site_id: site, site_namespace: namespace,
    associations: [{item_id: id, binding_id: binding}], geography: null, raw: {facility_name: 'Sede', geography: {state: 'accepted_approximate', valid: true, banner: 'app. sulla via'}}});
  const first = clone('a', 'a-shared', 'shared'), second = clone('b', 'b-shared', 'shared');
  second.geography = {state: 'to_verify'};
  const another = clone('a', 'a-other', 'other', 'canonical', 41.91);
  another.geography = {state: 'accepted_approximate', valid: true, banner: 'app. sulla via'};
  const privateSite = clone('a', 'private-a', 'shared', 'preparation/private');
  const groups = [[first, second, first], [another], [privateSite]];
  const before = JSON.stringify(groups);
  const describe = row => ({category, title: row.title, kind: row.site_id, status: {label: row.site_id}});
  const sites = {groups: () => groups, siblings: row => groups.find(group => group.includes(row))};
  const markers = siteMarkers([first, second], {sites, describe});
  assert.equal(markers.length, 3);
  assert.equal(markers[0].serviceCount, 2);
  assert.equal(markers[0].choose().items.length, 2);
  assert.deepEqual(Array.from(markers[0].serviceIds), ['a', 'b']);
  assert.equal(markers[0].choose().associations.length, 2);
  assert.equal(markers[0].choose().associations[0].binding_id, 'a-shared');
  assert.equal(markers[1].choose().associations[0].binding_id, 'a-other');
  assert.notEqual(markers[0].viewKey, markers[2].viewKey, 'same site text/point does not cross the private namespace');
  assert.notEqual(markers[0].viewKey, markers[1].viewKey, 'one service at two sites keeps two marker identities');
  assert.equal(markers[1].lat, another.latitude);
  assert.equal(markers[1].statuses[0].label, 'other', 'same service ID never reuses another site status');
  assert.match(markers[0].html, /site-total">2/);
  assert.match(markers[0].label, /Posizione da verificare/);
  assert.doesNotMatch(markers[0].html, /geography-marker-hint|>\?</);
  assert.doesNotMatch(markers[0].html, /app\. sulla via/, 'null binding geography cannot borrow a service-level acceptance');
  assert.match(markers[1].html, /app\. sulla via/);
  assert(!('anchor' in markers[0].choose()));
  assert.equal(JSON.stringify(groups), before);
  const unnamed = {...first, address: '', raw: {}};
  const [single] = siteMarkers([unnamed], {sites: {groups: () => [[unnamed, unnamed]], siblings: () => [unnamed, unnamed]}, describe});
  assert.equal(single.name, 'Servizio a', 'duplicate bindings never label one service as several');
  assert.equal(single.serviceCount, 1);
  const {createPresentation} = await environment().load('features/services/presentation.js');
  const presentation = createPresentation({snapshot: () => ({categories: []}), context: {}, translate: (key, values, fallback) => fallback});
  assert.match(presentation.renderSiteCount({raw: {site_count: 2}}), /2 sedi/);
  assert.match(presentation.renderSiteCount({raw: {site_count: 0}}), /0 sedi/);
  assert.equal(presentation.renderSiteCount({raw: {places: [first, another]}}), '', 'counts come from the provider, never inferred from clones');
  const colocated = ['Via dei Servizi SNC', 'Viale delle Attivita SNC', 'Piazzetta dei Servizi'].map((address, index) => ({
    ...clone('a', 'binding-' + index, 'site-' + index), address, raw: {facility_name: 'Trial source 1'},
  }));
  const named = siteMarkers(colocated, {sites: {groups: () => colocated.map(row => [row]), siblings: row => [row]}, describe});
  assert.equal(new Set(named.map(marker => marker.label)).size, 3, 'accessible captions retain distinct addresses');
  for (let index = 0; index < named.length; index++) {
    assert.equal(named[index].name, 'Trial source 1', 'visible place labels omit the address');
    assert(named[index].label.includes(colocated[index].address));
    assert.equal(named[index].compactName, named[index].name, 'visible compact captions keep only the place name');
    assert.equal(named[index].lat, colocated[index].latitude);
    assert.equal(named[index].lng, colocated[index].longitude);
    assert.equal(named[index].serviceCount, 1);
    assert.equal(named[index].choose().associations[0].binding_id, 'binding-' + index);
  }
  console.log('PASS: shared markers count services once, preserve binding associations and private namespaces, and keep site-specific geography/status');
})().catch(error => {console.error(error); process.exitCode = 1;});
