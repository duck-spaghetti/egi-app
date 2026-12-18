/** History display distinguishes additions/removals and exact origins without granting recovery. */
const assert = require('node:assert/strict');
const {environment} = require('./module_fixture.cjs');
(async () => {
  const m = await environment().load('features/community/version-history.js');
  const history = m.versionHistoryMarkup({versions: [{id: 'v3', label: 'Versione 3', current: true, reason: '<Motivo>'}], total: 4, offset: 0, hasMore: true});
  assert.match(history, /1–1 di 4/); assert.match(history, /Corrente/); assert.match(history, /&lt;Motivo&gt;/);
  assert.doesNotMatch(history, /Autore:|Data:/, 'missing metadata is not reconstructed');
  const changes = [{label: 'Orari', siteLabel: 'Scuola', before: {present: false}, after: {present: true, text: '<Lun 9–12>'}},
    {label: 'Prestazioni', siteLabel: 'Sede B', before: {present: true, text: 'Pasti'}, after: {present: false}}];
  const comparison = m.versionComparisonMarkup({changes});
  assert.match(comparison, /Aggiunta/); assert.match(comparison, /Rimozione/); assert.match(comparison, /&lt;Lun 9–12&gt;/);
  const fields = [{key: 'opaque-hours-a', label: 'Orari', siteLabel: 'Sede A', choices: [{versionId: 'v1', label: 'Versione 1', available: true}]},
    {key: 'opaque-offers-b', label: 'Prestazioni', siteLabel: 'Sede B', choices: [{versionId: 'v2', label: 'Versione 2', available: true}, {versionId: 'foreign', label: 'Non disponibile', available: false}]}];
  const before = JSON.stringify(fields);
  const selected = m.recoveryChoicesMarkup({fields, selections: [{fieldKey: 'opaque-hours-a', versionId: 'v1'}, {fieldKey: 'opaque-offers-b', versionId: 'v2'}]});
  assert.match(selected, /value="v1" selected/); assert.match(selected, /value="v2" selected/);
  assert.match(selected, /value="foreign" disabled/); assert.match(selected, /Conserva il valore corrente/);
  const preview = m.recoveryPreviewMarkup({valid: false, changes, dependencies: ['Nuova verifica geografica richiesta'], origins: [{fieldLabel: 'Orari', siteLabel: 'Sede A', versionLabel: 'Versione 1'}]});
  assert.match(preview, /data-recovery-confirm disabled/); assert.match(preview, /Nuova verifica geografica richiesta/);
  assert.match(preview, /Sede A: Versione 1/);
  const emptyMessage='I valori mostrati sono invariati; il recupero può creare una nuova sede <come indicato nelle dipendenze>.';
  const unchanged=m.recoveryPreviewMarkup({valid:false,changes:[],dependencies:['Distacco esplicito del server'],emptyMessage});
  assert.match(unchanged,/I valori mostrati sono invariati/);
  assert.match(unchanged,/&lt;come indicato nelle dipendenze&gt;/);
  assert.doesNotMatch(unchanged,/Nessuna differenza da mostrare/);
  assert.match(unchanged,/data-recovery-confirm disabled/,'display text never authorizes recovery');
  assert.match(m.recoveryPreviewMarkup({dependencies:['Distacco esplicito del server']}),/Nessuna differenza da mostrare/,'the renderer does not infer a message from dependency text');
  assert.doesNotMatch(m.versionComparisonMarkup({changes,emptyMessage}),/I valori mostrati sono invariati/);
  assert.equal(JSON.stringify(fields), before);
  assert.doesNotMatch(history + comparison + selected + preview, /<form|action=|href=/, 'display never invents a route or submits');
  console.log('PASS: bounded history metadata, explicit additions/removals, multi-version field origins and disabled invalid preview');
})().catch(error => {console.error(error); process.exitCode = 1;});
