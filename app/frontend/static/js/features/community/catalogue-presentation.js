/** Render B's authorized context.v1 state; never load data or choose permissions. */
const italian = {
  title: 'Catalogo', trial: 'Catalogo di prova · non pubblicato', published: 'Catalogo pubblicato',
  preparations: 'Preparazioni', legacy: 'Catalogo precedente', loading: 'Caricamento del catalogo…',
  unavailable: 'Catalogo non disponibile', changed: 'Il catalogo è cambiato. Ricarica il contesto.',
  expired: 'Il ritorno alla mappa è scaduto. Puoi riaprire questo catalogo senza i filtri del ritorno scaduto.',
  projectionExpired: 'Il caricamento del catalogo è scaduto. Ricarica questo catalogo.',
  received: 'schede ricevute', of: 'di',
  invalid: 'Contesto non valido', forbidden: 'Accesso al contesto non disponibile',
  removed: 'Filtri rimossi', library: 'Altre preparazioni consultabili in Community',
  total: 'servizi totali', filtered: 'risultati', placed: 'con punto', unplaced: 'senza punto',
  markers: 'marker', proposals: 'proposte aperte', affected: 'servizi con proposte',
};

/** Bind a single native control to callbacks owned by B's navigation provider. */
export function createCataloguePresentation({root = document, onSelect, onAction, text = {}} = {}) {
  const labels = {...italian, ...text};
  const select = root.getElementById('local-catalogue');
  const summary = root.getElementById('local-catalogue-summary');
  const status = root.getElementById('local-catalogue-status');
  const counts = root.getElementById('catalogue-filter-counts');
  const removed = root.getElementById('catalogue-removed-filters');
  const problem = root.getElementById('catalogue-problem');
  const actions = root.getElementById('catalogue-actions');
  const library = root.getElementById('catalogue-library-only');
  if (!select || !summary || !status || !counts || !removed || !problem || !actions || !library) {
    throw new Error('Catalogue presentation nodes are required');
  }
  let selected = null;
  let contexts = [];
  let recoveryInSummary = false;
  const abort = new AbortController();
  const title = () => selected ? `${selected.label} · ${selected.mode === 'trial' ? labels.trial : selected.mode === 'published' ? labels.published : labels.legacy}` : labels.title;
  function clearResults() {
    recoveryInSummary = false;
    problem.textContent = '';
    problem.hidden = true;
    summary.hidden = true;
    counts.textContent = '';
    removed.textContent = '';
    removed.hidden = true;
    actions.replaceChildren();
  }
  function renderError(code) {
    clearResults();
    recoveryInSummary = true;
    const message = code === 'transition_expired' ? labels.expired :
      code === 'map_projection_expired' ? labels.projectionExpired : code === 'catalogue_changed' ? labels.changed :
      code === 'invalid_context' ? labels.invalid :
      ['permission_denied', 'session_invalid'].includes(code) ? labels.forbidden : labels.unavailable;
    problem.textContent = message;
    problem.hidden = false;
    status.textContent = message;
    summary.textContent = `${title()} · ${message}`;
    summary.dataset.state = 'error';
    summary.hidden = false;
  }
  function showActions(items = []) {
    actions.replaceChildren();
    for (const action of items) {
      if (!action || typeof action.code !== 'string' || typeof action.label !== 'string') continue;
      const button = root.createElement('button');
      button.type = 'button'; button.textContent = action.label;
      button.addEventListener('click', () => onAction?.(action), {signal: abort.signal});
      actions.append(button);
      if (recoveryInSummary && action.code === 'reload_context') {
        const recovery = button.cloneNode(true);
        recovery.dataset.catalogueRecovery = 'true';
        recovery.addEventListener('click', () => onAction?.(action), {signal: abort.signal});
        summary.append(' ', recovery);
      }
    }
  }
  select.addEventListener('change', () => {
    const target = contexts.find(item => item.context_key === select.value);
    if (!target || target.available === false) {renderError('invalid_context'); return;}
    clearResults();
    status.textContent = labels.loading;
    summary.textContent = `${title()} · ${labels.loading}`;
    summary.dataset.state = 'loading';
    summary.hidden = false;
    onSelect?.(target.context_key);
  }, {signal: abort.signal});
  return {
    contexts(envelope, selectedKey) {
      clearResults();
      summary.dataset.schema = 'context.v1';
      selected = null;
      contexts = [];
      select.replaceChildren();
      if (envelope?.schema_version !== 1 || !Array.isArray(envelope.items)) {
        renderError('invalid_context'); return;
      }
      const unique = new Set();
      if (envelope.items.some(item => {
        if (!item || typeof item.context_key !== 'string' || !item.context_key ||
            typeof item.label !== 'string' || item.catalogue_revision == null ||
            unique.has(item.context_key)) return true;
        unique.add(item.context_key); return false;
      })) {renderError('invalid_context'); return;}
      contexts = envelope.items;
      selected = contexts.find(item => item.context_key === selectedKey) || null;
      select.replaceChildren();
      const groups = new Map();
      for (const item of contexts) {
        const groupName = item.group || (item.preparation_id ? labels.preparations : '');
        let parent = select;
        if (groupName) {
          if (!groups.has(groupName)) {
            const group = root.createElement('optgroup');group.label = groupName;
            select.append(group);groups.set(groupName, group);
          }
          parent = groups.get(groupName);
        }
        const option = root.createElement('option');
        option.value = item.context_key;option.textContent = item.label;
        option.disabled = item.available === false;
        parent.append(option);
      }
      library.hidden = !(envelope.library_only_entries?.length);
      const legacyLink = root.getElementById('complete-preparations');
      if (legacyLink) legacyLink.hidden = true;
      select.value = selectedKey;
      clearResults();problem.hidden = true;
      if (!selected) {renderError('invalid_context'); return;}
      if (selected.available === false) {renderError(selected.reason_code); return;}
      status.textContent = labels.loading;
      summary.textContent = `${title()} · ${labels.loading}`;
      summary.dataset.state = 'loading';
      summary.hidden = false;
    },
    /** Display received rows only; the provider alone validates and adopts a complete projection. */
    progress(snapshot) {
      if (!selected || summary.dataset.state !== 'loading' ||
          snapshot?.context_key !== selected.context_key ||
          snapshot.catalogue_revision !== selected.catalogue_revision) return;
      clearResults();
      const valid = Number.isSafeInteger(snapshot.loaded) && Number.isSafeInteger(snapshot.total) &&
        snapshot.loaded >= 0 && snapshot.total >= 0 && snapshot.loaded <= snapshot.total;
      const progress = valid ? ` ${snapshot.loaded} ${labels.of} ${snapshot.total} ${labels.received}` : '';
      status.textContent = `${labels.loading}${progress}`;
      summary.textContent = `${title()} · ${status.textContent}`;
      summary.dataset.state = 'loading';
      summary.hidden = false;
    },
    state(snapshot) {
      if (!selected || snapshot?.context_key !== selected.context_key ||
          snapshot.catalogue_revision !== selected.catalogue_revision) {
        renderError('catalogue_changed'); return;
      }
      if (snapshot.error) {renderError(snapshot.error.code);showActions(snapshot.actions);return;}
      clearResults();problem.hidden = true;
      const values = snapshot.result_counts;
      const names = [['services_total', 'total'], ['services_filtered', 'filtered'],
        ['services_with_point', 'placed'], ['services_without_point', 'unplaced'],
        ['markers', 'markers'], ['active_proposals', 'proposals'], ['services_with_active_proposals', 'affected']];
      const parts = names.filter(([key]) => Number.isInteger(values?.[key]) && values[key] >= 0)
        .map(([key, label]) => `${values[key]} ${labels[label]}`);
      counts.textContent = parts.join(' · ');
      status.textContent = title();
      summary.textContent = [title(), ...parts.slice(0, 5)].join(' · ');
      summary.dataset.state = 'ready';
      const filters = snapshot.removed_filters || [];
      removed.textContent = filters.length ? `${labels.removed}: ${filters.map(item =>
        [item.label, typeof item.reason_label === 'string' ? item.reason_label : ''].filter(Boolean).join(' — ')).join('; ')}` : '';
      removed.hidden = !filters.length;
      if (filters.length) {
        summary.textContent = `${title()} · ${removed.textContent}`;
        summary.hidden = false;
      }
      showActions(snapshot.actions);
    },
    error(code, availableActions = []) {renderError(code);showActions(availableActions);},
    dispose() {abort.abort();},
  };
}

/** Mirror only the old rendered label until B mounts context.v1; no transport logic. */
export function mirrorLegacyCatalogue(root = document) {
  const select = root.getElementById('local-catalogue');
  const status = root.getElementById('local-catalogue-status');
  const summary = root.getElementById('local-catalogue-summary');
  if (!select || !status || !summary) return;
  const update = () => {
    if (summary.dataset.schema === 'context.v1') return;
    summary.hidden = true;
    summary.textContent = [select.selectedOptions?.[0]?.textContent, status.textContent].filter(Boolean).join(' · ');
  };
  new MutationObserver(update).observe(status, {childList: true, subtree: true, characterData: true});
  select.addEventListener('change', update);
  update();
}
if (typeof document !== 'undefined') mirrorLegacyCatalogue();
