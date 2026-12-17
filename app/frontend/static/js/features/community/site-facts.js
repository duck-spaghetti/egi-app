/** Display B's effective site facts and their common/specific attribution, never merge them. */
import {escapeHtml} from '../../format.js';
import {r2Info, r2Hours, r2Contacts} from '../services/r2-card.js';

const FIELDS = {schedules: 'Orari', prestations: 'Prestazioni', contacts: 'Contatti',
  conditions: 'Accesso e destinatari', costs: 'Costi', directions: 'Indicazioni'};

/** Use the existing CM grammar on the factual allowlist without evidence controls. */
function displayCard(facts) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return null;
  const detail = {};
  for (const key of Object.keys(FIELDS).filter(key => key !== 'directions')) {
    const values = facts[key] ?? [];
    if (!Array.isArray(values) || values.some(value => !value || typeof value !== 'object' || Array.isArray(value))) return null;
    detail[key] = values.map(value => ({...value, evidence: []}));
  }
  return {data_status: 'egi_live_trial', r2_detail: detail};
}

/** Section identities are scoped by the caller so common and selected facts can coexist. */
function factSections(facts, prefix, renderContact) {
  const card = displayCard(facts);
  if (!card) return '<p role="status">Dettagli della sede temporaneamente non disponibili.</p>';
  return r2Info(card, {sectionId: `${prefix}-info`}) + r2Hours(card, {sectionId: `${prefix}-orari`}) +
    r2Contacts(card, renderContact, {sectionId: `${prefix}-contatti`}) +
    `<section class="detail-section service-section" id="sec-${escapeHtml(prefix)}-indicazioni"><h3>Indicazioni</h3><p>${escapeHtml(typeof facts.directions === 'string' && facts.directions || 'Indicazioni non specificate.')}</p></section>`;
}

/** Render only an explicit binding and B's effective view; absence and [] stay distinct at B. */
export function renderSiteFacts({common, site, sectionPrefix = 'selected-site', renderContact} = {}) {
  if (!site || !site.binding_id) return '<p role="status">Scegli una sede per consultarne orari e prestazioni.</p>';
  if (!Array.isArray(site.inherited_keys) || !site.effective) return '<p role="status">Dettagli della sede temporaneamente non disponibili.</p>';
  const attribution = `<dl class="service-site-attribution">${Object.entries(FIELDS).map(([key, label]) =>
    `<div><dt>${label}</dt><dd>${site.inherited_keys.includes(key) ? 'Valore comune del servizio' : 'Specifico per questa sede'}</dd></div>`).join('')}</dl>`;
  return `<div class="service-site-facts"><h3>${escapeHtml(site.label || site.address || 'Sede selezionata')}</h3>${attribution}` +
    factSections(site.effective, sectionPrefix, renderContact) +
    `<details class="service-site-common"><summary>Valori comuni del servizio</summary>${factSections(common, `${sectionPrefix}-common`, renderContact)}</details></div>`;
}
