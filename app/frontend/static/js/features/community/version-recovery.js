/** Own only the recovery selection draft; B's callbacks own preview/CAS and the single writer. */
import {escapeHtml} from '../../format.js';
import {recoveryChoicesMarkup, recoveryPreviewMarkup} from './version-history.js';

/** Require offered same-item origins and a fresh provider preview before one explicit confirmation. */
export function createVersionRecovery({host, onPreview, onConfirm}) {
  let state = {}, draft = {mode: 'fields', selections: [], completeVersionId: ''};
  let preview = null, consumed = false, busy = false, generation = 0, disposed = false, message = '';
  let expiryTimer = null;
  let unknown = false, confirmedReceipt = null;
  const controller = new AbortController();
  const expiryTime = value => typeof value?.expiresAt === 'string' ? Date.parse(value.expiresAt) : NaN;
  const unexpired = value => Number.isFinite(expiryTime(value)) && expiryTime(value) > Date.now();
  function clearExpiry() {
    if (expiryTimer != null) clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  function refreshExpiry() {
    if (disposed || !preview?.valid || consumed) return;
    if (!unexpired(preview)) {
      clearExpiry();
      preview = {...preview, valid: false};
      message = 'Anteprima scaduta. Ricalcola l’anteprima prima di confermare.';
      const confirm = host.querySelector('[data-recovery-confirm]');
      if (confirm) confirm.disabled = true;
      host.querySelector('[data-recovery-status]').textContent = message;
      if (document.activeElement === confirm) host.querySelector('[data-recovery-preview]')?.focus();
    }
  }
  function scheduleExpiry() {
    clearExpiry();
    if (!preview?.valid || consumed) return;
    expiryTimer = setTimeout(() => {
      refreshExpiry();
      if (preview?.valid && !disposed) scheduleExpiry();
    }, Math.min(2147483647, Math.max(0, expiryTime(preview) - Date.now())));
  }
  function payload() {
    if (typeof state.currentVersionId !== 'string' || !state.currentVersionId) return null;
    if (draft.mode === 'complete') {
      if (!state.versions?.some(version => version.id === draft.completeVersionId && version.available === true)) return null;
      return {currentVersionId: state.currentVersionId, mode: 'complete', completeVersionId: draft.completeVersionId};
    }
    if (!draft.selections.length || draft.selections.some(selection => !state.fields?.some(field =>
      field.key === selection.fieldKey && field.choices?.some(choice => choice.versionId === selection.versionId && choice.available === true)))) return null;
    return {currentVersionId: state.currentVersionId, mode: 'fields', selections: draft.selections.map(selection => ({...selection}))};
  }
  function render(focus) {
    if (disposed) return;
    host.innerHTML = recoveryChoicesMarkup({...state, ...draft}) +
      (preview ? recoveryPreviewMarkup({...preview, valid: preview.valid === true && !consumed && unexpired(preview)}) : '') +
      (unknown ? '<button type="button" data-recovery-repeat>Ripeti richiesta</button>' : '') +
      `<p data-recovery-status role="status">${escapeHtml(message)}</p>`;
    if (busy) host.setAttribute('aria-busy', 'true');
    else host.removeAttribute('aria-busy');
    if (busy) host.querySelectorAll('select,button').forEach(control => {control.disabled = true;});
    else if (unknown) host.querySelectorAll('select,button').forEach(control => {control.disabled = !control.hasAttribute('data-recovery-repeat');});
    if (focus) [...host.querySelectorAll(focus.selector)].find(control =>
      focus.fieldKey == null || control.dataset.recoveryField === focus.fieldKey)?.focus();
  }
  function update(value) {
    if (disposed) return;
    generation++;
    clearExpiry();
    state = value;
    draft = {mode: 'fields', selections: [], completeVersionId: ''};
    preview = null; consumed = false; busy = false; message = '';
    unknown = false; confirmedReceipt = null;
    render();
  }
  function change(event) {
    if (disposed || busy || unknown) return;
    const control = event.target;
    if (!host.contains(control)) return;
    let focus;
    if (control.hasAttribute('data-recovery-mode')) {
      if (!['fields', 'complete'].includes(control.value)) return;
      draft.mode = control.value;
      focus = {selector: '[data-recovery-mode]'};
    } else if (control.hasAttribute('data-recovery-complete')) {
      draft.completeVersionId = control.value;
      focus = {selector: '[data-recovery-complete]'};
    } else if (control.hasAttribute('data-recovery-field')) {
      const fieldKey = control.dataset.recoveryField;
      const field = state.fields?.find(item => item.key === fieldKey);
      if (!field) return;
      draft.selections = draft.selections.filter(choice => choice.fieldKey !== fieldKey);
      if (field.choices?.some(choice => choice.versionId === control.value && choice.available === true)) {
        draft.selections.push({fieldKey, versionId: control.value});
      }
      focus = {selector: '[data-recovery-field]', fieldKey};
    } else return;
    generation++; preview = null; consumed = false; message = '';
    clearExpiry();
    render(focus);
  }
  async function click(event) {
    if (disposed || busy) return;
    const control = event.target.closest('[data-recovery-preview],[data-recovery-confirm],[data-recovery-repeat]');
    if (!control || !host.contains(control) || control.disabled) return;
    if (unknown) {
      if (control.hasAttribute('data-recovery-repeat') && confirmedReceipt) await confirmReceipt();
      return;
    }
    if (control.hasAttribute('data-recovery-preview')) {
      const selection = payload();
      if (!selection) {message = 'Scegli una versione o almeno un campo recuperabile.'; render({selector: '[data-recovery-preview]'}); return;}
      const request = ++generation;
      clearExpiry();
      busy = true; preview = null; consumed = false; message = ''; render();
      try {
        const result = await onPreview(selection);
        if (disposed || request !== generation) return;
        const valid = result?.valid === true && result.currentVersionId === state.currentVersionId &&
          typeof result.previewId === 'string' && result.previewId && typeof result.digest === 'string' && result.digest && unexpired(result);
        preview = {...result, valid: Boolean(valid)};
        if (!valid && !result?.message) message = 'Anteprima non confermabile. Verifica le dipendenze o ricarica la scheda.';
        scheduleExpiry();
      } catch {
        if (!disposed && request === generation) message = 'Impossibile preparare l’anteprima. Riprova.';
      } finally {
        if (!disposed && request === generation) {busy = false; render({selector: preview?.valid ? '[data-recovery-confirm]' : '[data-recovery-preview]'});}
      }
    } else {
      refreshExpiry();
      if (!preview?.valid || consumed || !unexpired(preview) || preview.currentVersionId !== state.currentVersionId) return;
      confirmedReceipt = Object.freeze({currentVersionId: state.currentVersionId, previewId: preview.previewId, digest: preview.digest});
      await confirmReceipt();
    }
  }
  async function confirmReceipt() {
    const request = ++generation;
    clearExpiry();
    busy = true; consumed = true; message = ''; render();
    try {
      const result = await onConfirm({...confirmedReceipt});
      if (disposed || request !== generation) return;
      if (result?.outcome === 'unknown' && result.retryable === true) {
        unknown = true;
        message = typeof result.message === 'string' && result.message || 'Esito non ancora noto. Puoi ripetere la stessa richiesta.';
      } else {
        unknown = false;
        confirmedReceipt = null;
        if (['unknown', 'refused'].includes(result?.outcome)) {
          preview = null;
          message = 'Conferma non completata. Ricarica l’anteprima prima di riprovare.';
        } else message = 'Conferma inviata. Attendi l’aggiornamento della scheda.';
      }
    } catch {
      if (!disposed && request === generation) {
        unknown = false; confirmedReceipt = null; preview = null;
        message = 'Conferma non completata. Ricarica l’anteprima prima di riprovare.';
      }
    } finally {
      if (!disposed && request === generation) {busy = false; render({selector: unknown ? '[data-recovery-repeat]' : '[data-recovery-preview]'});}
    }
  }
  host.addEventListener('change', change, {signal: controller.signal});
  host.addEventListener('click', click, {signal: controller.signal});
  document.addEventListener('visibilitychange', refreshExpiry, {signal: controller.signal});
  window.addEventListener('focus', refreshExpiry, {signal: controller.signal});
  return {update, selection: () => payload(), dispose() {disposed = true; generation++; clearExpiry(); controller.abort(); host.removeAttribute('aria-busy');}};
}
