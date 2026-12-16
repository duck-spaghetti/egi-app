/** Present A/B's geographic facts without granting publication or moving points. */
import {escapeHtml} from '../../format.js';

const STATES = new Set(['missing', 'to_verify', 'discordant', 'accepted_exact', 'accepted_approximate']);
const BANNERS = new Set(['approssimazione al civico', 'app. sulla via']);

/** Return display-only warnings; decision/review/actor evidence never enters markup. */
export function geographyPresentation(geography, {translate = (key, values, fallback) => fallback} = {}) {
  const t = (key, fallback) => translate(`map.geography.${key}`, {}, fallback);
  if (!geography) return {state: 'unknown', label: '', directions: '', markerLabel: '', html: ''};
  let state = STATES.has(geography.state) ? geography.state : 'to_verify';
  if (state.startsWith('accepted_') && geography.valid !== true) state = 'to_verify';
  const approximate = state === 'accepted_approximate';
  let label = '';
  if (approximate) label = BANNERS.has(geography.banner) ? geography.banner : t('approximate', 'Posizione approssimata');
  else if (state === 'missing') label = t('missing', 'Posizione non disponibile');
  else if (state === 'to_verify') label = t('to_verify', 'Posizione da verificare');
  else if (state === 'discordant') label = t('discordant', 'Posizione discordante');
  const directions = typeof geography.directions === 'string' ? geography.directions : '';
  const markerLabel = approximate ? label : ['to_verify', 'discordant'].includes(state) ? label : '';
  const symbol = approximate ? '≈' : '?';
  const caution = approximate ? t('routing_caution', 'Il punto è approssimato: segui anche le indicazioni per raggiungere il servizio.') : '';
  const html = label ? `<section class="geography-warning" data-geography-state="${state}" aria-label="${escapeHtml(label)}"><strong><span aria-hidden="true">${symbol}</span> ${escapeHtml(label)}</strong>${directions ? `<p>${escapeHtml(directions)}</p>` : ''}${caution ? `<p>${escapeHtml(caution)}</p>` : ''}</section>` : '';
  return {state, approximate, label, directions, markerLabel, html};
}

/** Add a non-color uncertainty cue before selection; coordinates remain B's real point. */
export function geographyMarkerHint(geography, options) {
  const display = geographyPresentation(geography, options);
  if (!display.markerLabel) return '';
  return `<span class="geography-marker-hint" role="img" aria-label="${escapeHtml(display.markerLabel)}" title="${escapeHtml(display.markerLabel)}">${display.approximate ? '≈' : '?'}</span>`;
}

/** Keep per-place facts separate when B does not identify a unique principal place. */
export function serviceGeographyPresentation(service, {availabilityError = false, ...options} = {}) {
  const t = (key, fallback) => options.translate?.(`map.geography.${key}`, {}, fallback) || fallback;
  if (availabilityError) {
    const label = t('unavailable', 'Posizione temporaneamente non disponibile');
    return {state: 'unavailable', entries: [], labels: [label], html: `<p class="geography-warning" role="status">${escapeHtml(label)}</p>`};
  }
  if (service?.geography) {
    const display = geographyPresentation(service.geography, options);
    return {...display, entries: [display], labels: display.label ? [display.label] : []};
  }
  const places = Array.isArray(service?.places) ? service.places : [];
  const entries = places.map((place, index) => ({...geographyPresentation(place.geography, options),
    placeLabel: String(place.name || place.address || `${t('place', 'Sede')} ${index + 1}`)}));
  const html = entries.length ? `<div class="geography-places">${entries.map(entry => `<section><h3>${escapeHtml(entry.placeLabel)}</h3>${entry.html || (entry.state === 'unknown' ? `<p>${escapeHtml(t('unavailable', 'Posizione temporaneamente non disponibile'))}</p>` : '')}</section>`).join('')}</div>` : '';
  return {state: entries.length ? 'places' : 'unknown', entries,
    labels: [...new Set(entries.map(entry => entry.label).filter(Boolean))], html};
}
