/** Shared controlled site choice; catalogue adapters own identities, facts and writes. */
import {escapeHtml} from '../../format.js';
import {geographyPresentation} from './geography-presentation.js';

/** Validate the display seam without deriving a binding from an address or source key. */
export function siteSelection({sites = [], selectedId = null, availability = 'ready'} = {}) {
  const valid = Array.isArray(sites) && sites.every(site => site && typeof site.id === 'string' && site.id.trim()) &&
    new Set(sites.map(site => site.id)).size === sites.length;
  if (!valid || !['ready', 'loading', 'unavailable'].includes(availability)) {
    return {sites: [], selected: null, availability: 'unavailable', staleSelection: false};
  }
  const selected = sites.find(site => site.id === selectedId) || null;
  return {sites, selected, availability, staleSelection: selectedId != null && !selected};
}

/** Render an explicit native choice, retaining sites without a geographic point. */
export function siteSelectorMarkup(value, {translate = (key, values, fallback) => fallback} = {}) {
  const state = siteSelection(value), t = (key, fallback, values = {}) => translate(`community.sites.${key}`, values, fallback);
  const disabled = state.availability !== 'ready' || !state.sites.length;
  const status = state.availability === 'loading' ? t('loading', 'Caricamento delle sedi…') :
    state.availability === 'unavailable' ? t('unavailable', 'Sedi temporaneamente non disponibili.') :
    !state.sites.length ? t('empty', 'Nessuna sede associata a questo servizio.') :
    state.staleSelection ? t('stale', 'La sede selezionata non è più disponibile. Scegli una sede.') :
    !state.selected ? t('choose', 'Scegli una sede per consultarne i dettagli.') : '';
  const label = site => String(site.label || site.address || t('site', 'Sede'));
  const selected = state.selected;
  return `<div class="service-site-selector"><label><span>${escapeHtml(t('label', 'Sede del servizio'))}</span>
    <select data-site-select aria-label="${escapeHtml(t('label', 'Sede del servizio'))}"${disabled ? ' disabled' : ''}><option value=""${!selected ? ' selected' : ''}>${escapeHtml(t('placeholder', 'Scegli una sede'))}</option>${state.sites.map(site => `<option value="${escapeHtml(site.id)}"${site === selected ? ' selected' : ''}>${escapeHtml(label(site))}</option>`).join('')}</select></label>
    <p class="service-site-count">${escapeHtml(t('count', `${state.sites.length} ${state.sites.length === 1 ? 'sede' : 'sedi'}`, {count: state.sites.length}))}</p>
    <p data-site-status role="status">${escapeHtml(status)}</p>
    <div data-site-summary>${selected ? `<h4>${escapeHtml(label(selected))}</h4>${selected.address ? `<p>${escapeHtml(selected.address)}</p>` : ''}${geographyPresentation(selected.geography, {translate}).html}` : ''}</div></div>`;
}

/** Request a user choice only; the owner accepts it after its navigation/draft guard. */
export function createSiteSelector({host, onSelect, translate}) {
  let state = {}, generation = 0, disposed = false;
  const controller = new AbortController();
  function update(value) {
    if (disposed) return;
    generation++;
    state = value;
    host.removeAttribute('aria-busy');
    const focused = host.contains(document.activeElement);
    host.innerHTML = siteSelectorMarkup(value, {translate});
    if (focused) host.querySelector('[data-site-select]')?.focus();
  }
  async function change(event) {
    const select = event.target.closest('[data-site-select]');
    if (!select || !host.contains(select) || select.disabled) return;
    const current = siteSelection(state), id = select.value;
    if (!id || id === current.selected?.id || !current.sites.some(site => site.id === id)) {
      select.value = current.selected?.id || '';
      return;
    }
    const request = ++generation;
    select.disabled = true;
    host.setAttribute('aria-busy', 'true');
    try {
      await onSelect(id);
    } catch {
      if (!disposed && generation === request) {
        host.querySelector('[data-site-status]').textContent = translate?.('community.sites.selection_failed', {}, 'Impossibile cambiare sede. Riprova.') || 'Impossibile cambiare sede. Riprova.';
      }
    } finally {
      if (!disposed && generation === request) {
        select.disabled = false;
        select.value = siteSelection(state).selected?.id || '';
        select.focus();
        host.removeAttribute('aria-busy');
      }
    }
  }
  host.addEventListener('change', change, {signal: controller.signal});
  return {update, dispose() {disposed = true; generation++; controller.abort(); host.removeAttribute('aria-busy');}};
}
