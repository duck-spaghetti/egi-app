/** Own only the recovery selection draft; B's callbacks own preview/CAS and the single writer. */
import {escapeHtml} from '../../format.js';
import {recoveryChoicesMarkup, recoveryPreviewMarkup} from './version-history.js';

/** Require offered same-item origins and a fresh provider preview before one explicit confirmation. */
export function createVersionRecovery({host, onPreview, onConfirm}) {
  let state = {}, draft = {mode: 'fields', selections: [], completeVersionId: ''};
  let preview = null, consumed = false, busy = false, generation = 0, disposed = false, message = '';
  const controller = new AbortController();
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
      (preview ? recoveryPreviewMarkup({...preview, valid: preview.valid === true && !consumed}) : '') +
      `<p data-recovery-status role="status">${escapeHtml(message)}</p>`;
    if (busy) host.setAttribute('aria-busy', 'true');
    else host.removeAttribute('aria-busy');
    if (busy) host.querySelectorAll('select,button').forEach(control => {control.disabled = true;});
    if (focus) [...host.querySelectorAll(focus.selector)].find(control =>
      focus.fieldKey == null || control.dataset.recoveryField === focus.fieldKey)?.focus();
  }
  function update(value) {
    if (disposed) return;
    generation++;
    state = value;
    draft = {mode: 'fields', selections: [], completeVersionId: ''};
    preview = null; consumed = false; busy = false; message = '';
    render();
  }
  function change(event) {
    if (disposed || busy) return;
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
    render(focus);
  }
  async function click(event) {
    if (disposed || busy) return;
    const control = event.target.closest('[data-recovery-preview],[data-recovery-confirm]');
    if (!control || !host.contains(control) || control.disabled) return;
    if (control.hasAttribute('data-recovery-preview')) {
      const selection = payload();
      if (!selection) {message = 'Scegli una versione o almeno un campo recuperabile.'; render({selector: '[data-recovery-preview]'}); return;}
      const request = ++generation;
      busy = true; preview = null; consumed = false; message = ''; render();
      try {
        const result = await onPreview(selection);
        if (disposed || request !== generation) return;
        const valid = result?.valid === true && result.currentVersionId === state.currentVersionId &&
          typeof result.previewId === 'string' && result.previewId && typeof result.digest === 'string' && result.digest;
        preview = {...result, valid: Boolean(valid)};
        if (!valid && !result?.message) message = 'Anteprima non confermabile. Verifica le dipendenze o ricarica la scheda.';
      } catch {
        if (!disposed && request === generation) message = 'Impossibile preparare l’anteprima. Riprova.';
      } finally {
        if (!disposed && request === generation) {busy = false; render({selector: preview?.valid ? '[data-recovery-confirm]' : '[data-recovery-preview]'});}
      }
    } else if (preview?.valid && !consumed && preview.currentVersionId === state.currentVersionId) {
      const request = ++generation, receipt = {currentVersionId: state.currentVersionId, previewId: preview.previewId, digest: preview.digest};
      busy = true; consumed = true; message = ''; render();
      try {
        await onConfirm(receipt);
        if (!disposed && request === generation) message = 'Conferma inviata. Attendi l’aggiornamento della scheda.';
      } catch {
        if (!disposed && request === generation) {preview = null; message = 'Conferma non completata. Ricarica l’anteprima prima di riprovare.';}
      } finally {
        if (!disposed && request === generation) {busy = false; render({selector: '[data-recovery-preview]'});}
      }
    }
  }
  host.addEventListener('change', change, {signal: controller.signal});
  host.addEventListener('click', click, {signal: controller.signal});
  return {update, selection: () => payload(), dispose() {disposed = true; generation++; controller.abort(); host.removeAttribute('aria-busy');}};
}
