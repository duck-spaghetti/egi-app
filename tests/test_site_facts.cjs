/** Site-effective facts cannot inherit another binding's opening hours or offerings in C. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {renderSiteFacts} = await environment().load('features/community/site-facts.js');
  const common = {prestations: [{prestation_id: 'p', label: 'Pasti comuni'}],
    schedules: [{scope: 'delivery', intervals: [{weekday: 1, start: '09:00', end: '10:00'}]}],
    contacts: [], conditions: [], costs: [{state: 'free'}], directions: 'Ingresso comune'};
  const site = {binding_id: 'school', label: 'Scuola', inherited_keys: ['conditions', 'costs'],
    effective: {prestations: [{prestation_id: 'school', label: 'Lezione <specifica>'}],
      schedules: [{scope: 'delivery', intervals: [{weekday: 2, start: '15:00', end: '17:00'}], evidence: [{text: 'PRIVATE'}]}],
      contacts: [], conditions: [], costs: [{state: 'free'}], directions: 'Porta 241/g'}};
  const before = JSON.stringify({common, site}), markup = renderSiteFacts({common, site});
  const effective = markup.split('<details class="service-site-common">')[0];
  assert.match(effective, /Lezione &lt;specifica&gt;/);
  assert.match(effective, /Mar/); assert.match(effective, /15:00–17:00/);
  assert.doesNotMatch(effective, /Pasti comuni|09:00–10:00|PRIVATE/);
  assert.match(markup, /Pasti comuni/); assert.match(markup, /09:00–10:00/);
  assert.match(markup, /Valore comune del servizio/); assert.match(markup, /Specifico per questa sede/);
  const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'common and selected sections have distinct anchors');
  const empty = renderSiteFacts({common, site: {...site, effective: {...site.effective, prestations: [], schedules: []}}});
  const emptySelected = empty.split('<details class="service-site-common">')[0];
  assert.doesNotMatch(emptySelected, /Pasti comuni|09:00|15:00|Lezione/);
  assert.match(emptySelected, /Orari non indicati/);
  assert.match(renderSiteFacts({common}), /Scegli una sede/);
  assert.match(renderSiteFacts({site: {...site, effective: null}, common}), /temporaneamente non disponibili/);
  assert.equal(JSON.stringify({common, site}), before);
  console.log('PASS: effective/common distinction, explicit empty fields, per-site hours/offerings and unique section identities');
})().catch(error => {console.error(error); process.exitCode = 1;});
