/** Live trial details retain structured CM facts without creating evidence controls. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const {createPresentation} = await environment().load('features/services/presentation.js');
  const model = createPresentation({context: {localCatalogue: {enabled: true, mode: 'trial'}},
    snapshot: () => ({categories: [], lang: 'it'}), translate: (key, values, fallback) => fallback || key});
  const details = {description: 'Descrizione <reale>', prestations: [{prestation_id: 'p', category: 'food', label: 'Pasti'}],
    conditions: [{type: 'audience', text: 'Adulti'}], costs: [{state: 'free'}],
    contacts: [{channel: 'phone', value: '+3906123', display: '06 123'}],
    schedules: [{scope: 'delivery', intervals: [{weekday: 1, start: '09:00', end: '10:00'}]}]};
  const raw = {data_status: 'egi_live_trial', catalogue_details: details, sources: [{source_name: 'Fonte autorizzata'}]};
  const poi = {id: 'item', raw}, before = JSON.stringify(raw);
  const information = model.renderInfoSection(poi);
  assert.match(information, /Pasti/); assert.match(information, /Adulti/); assert.match(information, /Gratuito/);
  assert.match(information, /Descrizione &lt;reale&gt;/);
  assert.match(model.renderHoursSection(poi), /Lun/); assert.match(model.renderHoursSection(poi), /09:00–10:00/);
  assert.match(model.renderContactsSection(poi), /tel:\+3906123/);
  assert.match(model.renderSourcesSection(poi), /Fonte autorizzata/);
  assert.equal(JSON.stringify(raw), before, 'display never edits the transported facts');
  const injected = {...poi, raw: {...raw, catalogue_details: {...details,
    schedules: [{...details.schedules[0], evidence: [{id: 'PRIVATE', text: 'PRIVATE'}]}],
    prestations: [{...details.prestations[0], evidence: [{id: 'PRIVATE', text: 'PRIVATE'}]}]}}};
  const markup = model.renderInfoSection(injected) + model.renderHoursSection(injected);
  assert.doesNotMatch(markup, /PRIVATE|data-r2-evidence|r2-evidence/);
  const invalid = {...poi, raw: {...raw, catalogue_details: {...details, schedules: 'invalid'}}};
  assert.match(model.renderInfoSection(invalid), /Dettagli strutturati di questa versione non disponibili/);
  assert.equal(model.renderHoursSection(invalid), '');
  assert.match(information, /<h4[^>]*>Costi<\/h4><div class="trial-card-copy"[^>]*>Gratuito/);
  assert.doesNotMatch(information, /<strong>Costi:/);
  const scopedText = 'Ambito da chiarire · Ambito da chiarire (scheda condivisa): Centro di ascolto <originale>';
  const scoped = {...poi, raw:{...raw, catalogue_details:{...details, conditions:[
    {type:'booking',scope:'unknown',text:scopedText}, {type:'audience',scope:'unknown',text:'Adulti'},
    {type:'referral',text:'Testo con Ambito da chiarire: nel mezzo'}]}}};
  const scopedBefore=JSON.stringify(scoped);
  const scopedMarkup=model.renderInfoSection(scoped);
  assert.match(scopedMarkup, /<li[^>]*>Centro di ascolto &lt;originale&gt; <details/);
  assert.match(scopedMarkup, /aria-label="Ambito da chiarire"/);
  assert.match(scopedMarkup, /Testo con Ambito da chiarire: nel mezzo/);
  assert.equal((scopedMarkup.match(/class="trial-scope-warning"/g)||[]).length,2);
  assert.equal(JSON.stringify(scoped),scopedBefore);
  const {r2Info}=await environment().load('features/services/r2-card.js');
  const legacy={data_status:'egi_canonical_provisional',r2_detail:{conditions:[{type:'booking',scope:'unknown',text:scopedText,evidence:[{id:'quote',text:scopedText}]}],costs:[{state:'free',evidence:[{id:'cost',text:'Gratuito originale'}]}]}};
  const legacyBefore=JSON.stringify(legacy),legacyMarkup=r2Info(legacy);
  assert.match(legacyMarkup, /<p><strong>Costi:<\/strong> Gratuito/,'Community proposal slot remains available');
  assert.match(legacyMarkup, /data-r2-evidence="condition:0"/);
  assert.match(legacyMarkup, /data-r2-evidence="cost:0"/);
  assert.doesNotMatch(legacyMarkup,/trial-scope-warning/);
  assert.equal(JSON.stringify(legacy),legacyBefore,'retained quotation and costs are unchanged');
  console.log('PASS: live trial structured description, prestations, access, cost, contacts and hours; no evidence or source mutation');
})().catch(error => {console.error(error); process.exitCode = 1;});
