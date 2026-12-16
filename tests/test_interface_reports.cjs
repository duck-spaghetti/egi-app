/** A private card ID is never reused as the target of a public report. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {createPresentation} = await environment().load('features/services/presentation.js');
  const poi = {id: 'same-public-and-private-id', title: 'Same label', contacts: [], raw: {}};
  const model = context => createPresentation({context, snapshot: () => ({categories: [], lang: 'it'}), translate: (key, values, fallback) => fallback || key});
  assert.match(model({}).renderServiceEnd(poi), /contribuisci/);
  for (const localCatalogue of [{mode: 'trial'}, {mode: 'private'}, {selected: 'provisional'}]) {
    assert.doesNotMatch(model({localCatalogue}).renderServiceEnd(poi), /contribuisci/);
  }
  for (const data_status of ['egi_canonical_provisional', 'unreviewed_operator_export']) {
    assert.doesNotMatch(model({}).renderServiceEnd({...poi, raw: {data_status}}), /contribuisci/);
  }
  assert.match(model({localCatalogue: {mode: 'published'}}).renderServiceEnd(poi), /poi_id=same-public-and-private-id/);
  console.log('PASS: trial/private/export IDs never feed public report forms; public actions remain explicit');
})().catch(error => {console.error(error); process.exitCode = 1;});
