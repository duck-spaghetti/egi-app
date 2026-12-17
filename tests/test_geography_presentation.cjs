/** Geographic evidence labels never become publication authority or alternate geometry. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {geographyPresentation, geographyMarkerHint, serviceGeographyPresentation} = await environment().load('features/community/geography-presentation.js');
  const exact = {state: 'accepted_exact', valid: true, latitude: 41.9, longitude: 12.5};
  assert.equal(geographyPresentation(exact).html, '');
  assert.equal(geographyMarkerHint(exact), '');
  for (const [precision, banner] of [['civic_estimate', 'approssimazione al civico'], ['street', 'app. sulla via'], ['square', 'app. sulla via']]) {
    const value = {...exact, state: 'accepted_approximate', precision, banner, directions: '<Ingresso> dal cancello laterale', actor_id: 'PRIVATE', review_id: 'PRIVATE'};
    const before = JSON.stringify(value), display = geographyPresentation(value);
    assert.equal(display.label, banner);
    assert.match(display.html, /&lt;Ingresso&gt;/);
    assert.match(display.html, /Il punto è approssimato/);
    assert.doesNotMatch(display.html, /PRIVATE/);
    assert.match(geographyMarkerHint(value), /role="img"/);
    assert(geographyMarkerHint(value).includes(banner));
    assert.equal(JSON.stringify(value), before, 'rendering does not move or rewrite coordinates');
  }
  assert.equal(geographyPresentation({...exact, state: 'accepted_approximate', valid: false, banner: 'app. sulla via'}).state, 'to_verify');
  for (const state of ['missing', 'to_verify', 'discordant']) {
    const display = geographyPresentation({state, valid: false});
    assert(display.label);
    assert(!display.approximate);
    assert(!('latitude' in display));
    assert(!('publish' in display));
  }
  for (const state of ['missing','to_verify','discordant']) assert.equal(geographyMarkerHint({state}), '', 'no question-mark badge on either map engine');
  const multiple = {geography: null, places: [
    {name: '<Sede A>', geography: {...exact, state: 'accepted_approximate', banner: 'app. sulla via'}},
    {name: 'Sede B', geography: {state: 'missing', valid: false, latitude: null, longitude: null}},
  ]};
  const before = JSON.stringify(multiple), display = serviceGeographyPresentation(multiple);
  assert.equal(display.state, 'places');
  assert.equal(display.entries.length, 2);
  assert.match(display.html, /&lt;Sede A&gt;/);
  assert.match(display.html, /app. sulla via/);
  assert.match(display.html, /Posizione non disponibile/);
  assert.equal(JSON.stringify(multiple), before);
  assert(!('latitude' in display), 'no first-place coordinate fallback');
  const unavailable = serviceGeographyPresentation({geography: null}, {availabilityError: true});
  assert.equal(unavailable.state, 'unavailable');
  assert.doesNotMatch(unavailable.html, /data-geography-state="missing"/);
  assert.equal(serviceGeographyPresentation({geography: null}).state, 'unknown');
  assert.equal(serviceGeographyPresentation({geography: exact, places: multiple.places}).entries.length, 1);
  const {createPresentation} = await environment().load('features/services/presentation.js');
  const presentation = createPresentation({snapshot: () => ({categories: []}), context: {}, translate: (key, values, fallback) => fallback || key});
  const poi = {id: 'public', title: 'Servizio', raw: {...multiple, data_status: 'canonical_public'}, latitude: null, longitude: null};
  assert.match(presentation.renderServiceHeader(poi), /app. sulla via/);
  assert.match(presentation.serviceButton(poi), /Posizione non disponibile/);
  assert.match(presentation.renderGeographySummary(poi), /Posizione non disponibile/);
  assert.match(presentation.renderGeographySummary(poi), /app. sulla via/);
  assert.equal(presentation.renderGeographySummary({raw: {}}), '');
  const {pinHtml} = await environment().load('features/map/pins.js');
  const pin = pinHtml({...poi, raw: {geography: {...exact, state: 'accepted_approximate', banner: 'app. sulla via'}}}, () => ({category: {}}));
  assert.match(pin, /geography-marker-hint/);
  assert.match(pin, /app. sulla via/);
  assert.doesNotMatch(pinHtml({...poi, raw: {}}, () => ({category: {}})), /geography-marker-hint/);
  console.log('PASS: exact/approximate/unresolved states, specific public banners, escaped directions and unchanged geometry');
})().catch(error => {console.error(error); process.exitCode = 1;});
