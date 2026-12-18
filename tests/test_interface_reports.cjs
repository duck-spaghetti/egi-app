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
  const href = '/community/preparazioni/p-actual?item=i-actual&catalogue=trial%2Fp-actual';
  const action = {key: 'open_community', available: true, href, label: 'Apri in Community <scheda>'};
  const local = model({localCatalogue: {enabled: true, mode: 'trial'}});
  const row = {...poi, raw: {actions: [action]}};
  const markup = local.renderServiceEnd(row);
  assert(markup.includes('href="/community/preparazioni/p-actual?item=i-actual&amp;catalogue=trial%2Fp-actual"'));
  assert.match(markup, /Apri in Community &lt;scheda&gt;/);
  assert.doesNotMatch(markup, /contribuisci|same-public-and-private-id/);
  assert.doesNotMatch(model({}).renderServiceEnd(row), /open-community/);
  assert.equal(local.renderServiceEnd(poi), '', 'no destination inferred from an ID');
  for (const invalid of [{...action, available: false}, {...action, label: ''},
    {...action, href: 'javascript:alert(1)'}, {...action, href: '//external.invalid/community'},
    {...action, href: '/community/../../outside'}, {...action, href: '/contribuisci'}]) {
    assert.equal(local.renderServiceEnd({...poi, raw: {actions: [invalid]}}), '');
  }
  assert.equal(local.renderServiceEnd({...poi, raw: {actions: [action, {...action, href: '/community/other'}]}}), '', 'ambiguous item destinations are not selected');
  const reportHref='/community/preparazioni/p-actual/segnalazioni/nuova?item=i-actual&version=v-viewed&catalogue=trial%2Fp-actual';
  const reportAction={key:'report_error',available:true,label:'Segnala un errore',href:reportHref};
  const trial={...poi,raw:{data_status:'egi_live_trial',actions:[action,reportAction]}};
  const reportMarkup=local.renderServiceEnd(trial);
  assert.match(reportMarkup,/class="[^"]*report-error/);assert(reportMarkup.includes('version=v-viewed'));assert.match(reportMarkup,/Segnala un errore/);
  assert.doesNotMatch(reportMarkup,/contribuisci|same-public-and-private-id/);
  for(const invalid of [{...reportAction,available:false},{...reportAction,label:''},{...reportAction,href:'/contribuisci?poi_id=private'},
    {...reportAction,href:'https://external.invalid/community/private'},{...reportAction,href:'//external.invalid/community/private'},
    {...reportAction,href:'/community/../../outside'}]) {
    assert.doesNotMatch(local.renderServiceEnd({...trial,raw:{...trial.raw,actions:[action,invalid]}}),/report-error/);
  }
  assert.doesNotMatch(local.renderServiceEnd({...trial,raw:{...trial.raw,actions:[reportAction,reportAction]}}),/report-error/);
  assert.doesNotMatch(local.renderServiceEnd({...trial,raw:{...trial.raw,actions:[]}}),/report-error|contribuisci/);
  assert.match(model({localCatalogue:{enabled:true,mode:'published'}}).renderServiceEnd(trial),/contribuisci/,'published retains its public report flow');
  console.log('PASS: trial/private/export IDs never feed public report forms; public actions remain explicit');
})().catch(error => {console.error(error); process.exitCode = 1;});
