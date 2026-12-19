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
  const {r2Hours}=await environment().load('features/services/r2-card.js');
  const intervals=[1,2,3,4,5,6].map(weekday=>({weekday,start:'08:30',end:'10:00'}));
  const hoursRaw={r2_detail:{schedules:[{scope:'service',text:'Colazione da Lunedì a Sabato 8:30-10:00',intervals,evidence:[]}]}};
  const hoursBefore=JSON.stringify(hoursRaw),hours=r2Hours(hoursRaw,{now:new Date('2026-12-19T08:00:00Z')});
  assert.match(hours,/<strong>Oggi, Sabato:<\/strong> 08:30–10:00/);
  assert.match(hours,/<strong>Lun–Sab<\/strong> 08:30–10:00/);
  assert.match(hours,/<p class="r2-hours-note">Colazione<\/p>/);
  assert.doesNotMatch(hours,/Colazione da Lunedì/);
  assert.doesNotMatch(hours,/<h[34][^>]*data-map-field-group="schedules"/);
  assert.equal(JSON.stringify(hoursRaw),hoursBefore);
  const short=r2Hours({r2_detail:{schedules:[{scope:'service',intervals:intervals.slice(0,3),evidence:[]}]}});
  assert.match(short,/<strong>Lun · Mar · Mer<\/strong>/);
  const different=r2Hours({r2_detail:{schedules:[{scope:'service',intervals,evidence:[]},{scope:'contact',text:'Segreteria su appuntamento',evidence:[]}]}});
  assert.match(different,/Segreteria su appuntamento/);
  const cost=model.renderInfoSection({...poi,raw:{...raw,catalogue_details:{...details,costs:[{state:'free',scope:'unknown',text:'Publisher gratuito:true; applicability/conditions unresolved'}]}}});
  assert.match(cost,/Gratuito <details/);
  assert.match(cost,/role="note">Publisher gratuito:true; applicability\/conditions unresolved/);
  assert.doesNotMatch(information,/<h4[^>]*data-map-field-group="description"/);
  const twoSlots={r2_detail:{schedules:[{scope:'service',intervals:[...intervals,...intervals.map(v=>({...v,start:'14:00',end:'16:00'}))],evidence:[]}]}};
  assert.match(r2Hours(twoSlots,{now:new Date('2026-12-19T08:00:00Z')}),/<strong>Lun–Sab<\/strong> 08:30–10:00, 14:00–16:00/);
  const qualified=model.renderInfoSection({...poi,raw:{...raw,catalogue_details:{...details,costs:[{state:'free',text:'Publisher gratuito:true; applicability/conditions unresolved; salvo contributo di 2 euro'}]}}});
  assert.match(qualified,/salvo contributo di 2 euro/,'concrete restrictions stay in the value');
  const appointments=r2Hours({r2_detail:{schedules:[{scope:'service',appointment_required:true,intervals,evidence:[]},{scope:'service',appointment_required:false,text:'Senza appuntamento da Lunedì a Sabato 8:30-10:00',evidence:[]}]}});
  assert.match(appointments,/Senza appuntamento da Lunedì a Sabato/,'different access modes cannot deduplicate each other');
  const literalSlots={r2_detail:{schedules:intervals.slice(0,5).flatMap(v=>[v,{...v,start:'13:00',end:'16:00'}]).map(v=>({scope:'service',text:['lun','mar','mer','gio','ven'][v.weekday-1]+': '+v.start+'–'+v.end,intervals:[v],evidence:[]}))}};
  const literalMarkup=r2Hours(literalSlots);assert.doesNotMatch(literalMarkup,/r2-hours-note/);assert.match(literalMarkup,/<strong>Lun–Ven<\/strong> 08:30–10:00, 13:00–16:00/);
  const saturday=r2Hours(literalSlots,{now:new Date('2026-12-19T08:00:00Z')});assert.match(saturday,/Oggi, Sabato:<\/strong> Chiuso/);
  const uncertain=r2Hours({r2_detail:{schedules:[{scope:'prestation',intervals:intervals.slice(0,5),evidence:[]}]}},{now:new Date('2026-12-19T08:00:00Z')});assert.match(uncertain,/Orari non indicati/);
  const overnight=r2Hours({r2_detail:{schedules:[{scope:'service',intervals:[{weekday:5,start:'23:00',end:'02:00',overnight:true}],evidence:[]}]}},{now:new Date('2026-12-19T00:30:00Z')});assert.match(overnight,/Oggi, Sabato:<\/strong> 00:00–02:00/);
  const {renderSourceQuote}=await environment().load('features/services/field-evidence.js');
  const sourceObject={id:'PRIVATE-ID',nome:'Ascolto',traduzioni:{it:'Ascolto',ar:'الاستماع'},descrizione:'Testo <originale>'},sourceCopy=JSON.stringify(sourceObject);
  const readable=renderSourceQuote(sourceCopy);assert.match(readable,/<mark>Ascolto<\/mark>/);assert.match(readable,/Testo &lt;originale&gt;/);assert.doesNotMatch(readable,/PRIVATE-ID|traduzioni|\{/);assert.equal(JSON.stringify(sourceObject),sourceCopy);
  assert.match(renderSourceQuote(sourceCopy,{language:'ar'}),/الاستماع/);
  const times=renderSourceQuote(JSON.stringify({inizio:'09:00',fine:'12:00'}));assert.match(times,/<dt>Inizio<\/dt>/);assert.match(times,/<mark>09:00<\/mark>/);assert.match(times,/<mark>12:00<\/mark>/);
  assert.match(renderSourceQuote('Prima riga\nSeconda riga'),/<mark>Prima riga\nSeconda riga<\/mark>/);
  assert.doesNotMatch(renderSourceQuote('<script>alert(1)</script>'),/<script>/);
  assert.match(renderSourceQuote(JSON.stringify({id:'ONLY-ID'})),/non contiene un passaggio testuale leggibile/);
  assert.match(renderSourceQuote(JSON.stringify({testo:['Prima frase','Seconda frase']})),/<mark>Seconda frase<\/mark>/,'nested retained text stays available');
  console.log('PASS: live trial structured description, prestations, access, cost, contacts and hours; no evidence or source mutation');
})().catch(error => {console.error(error); process.exitCode = 1;});
