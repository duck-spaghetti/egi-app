/** Geographic evidence labels never become publication authority or alternate geometry. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {geographyPresentation, geographyMarkerHint} = await environment().load('features/community/geography-presentation.js');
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
  assert.equal(geographyMarkerHint({state: 'missing'}), '', 'no invented missing-point marker');
  console.log('PASS: exact/approximate/unresolved states, specific public banners, escaped directions and unchanged geometry');
})().catch(error => {console.error(error); process.exitCode = 1;});
