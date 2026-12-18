/** Read-only history and recovery presentation; B owns eligible fields, previews and writers. */
import {escapeHtml} from '../../format.js';

const text = value => escapeHtml(typeof value === 'string' ? value : '');

/** Show only the bounded, authorized history page; absent attribution is not invented. */
export function versionHistoryMarkup({versions = [], total, offset = 0, hasMore = false, genealogy = []} = {}) {
  return `<section class="version-history"><h3>Cronologia delle versioni di lavoro</h3>
    <p>Le versioni storiche sono in sola lettura. Segnalazioni e atti di pubblicazione sono registri distinti.</p>
    ${Number.isInteger(total) ? `<p>${versions.length ? offset + 1 : 0}–${offset + versions.length} di ${total} versioni</p>` : ''}
    <ol>${versions.map(version => `<li><button type="button" data-history-version="${text(version.id)}">${text(version.label)}${version.current ? ' · Corrente' : ''}</button>${version.author ? `<p>Autore: ${text(version.author)}</p>` : ''}${version.date ? `<p>Data: ${text(version.date)}</p>` : ''}${version.reason ? `<p>Motivazione: ${text(version.reason)}</p>` : ''}</li>`).join('')}</ol>
    ${hasMore ? '<button type="button" data-history-more>Altre versioni</button>' : ''}
    ${genealogy.length ? `<h4>Genealogia autorizzata</h4><ul>${genealogy.map(origin => `<li><button type="button" data-history-origin="${text(origin.id)}">${text(origin.label)}</button></li>`).join('')}</ul>` : ''}</section>`;
}

/** Render before/after presence explicitly; values are display text, never raw dossiers. */
export function versionComparisonMarkup({fromLabel = 'Versione di partenza', toLabel = 'Versione di arrivo', changes = [], emptyMessage} = {}) {
  const value = item => item?.present === true ? `<p>${text(item.text)}</p>` : '<p><em>Assente</em></p>';
  const unchanged = typeof emptyMessage === 'string' && emptyMessage.trim() ? emptyMessage : 'Nessuna differenza da mostrare.';
  return `<section class="version-comparison"><h3>Confronto fra versioni</h3><p>${text(fromLabel)} → ${text(toLabel)}</p>
    ${changes.length ? `<ul>${changes.map(change => {
      const kind = change.before?.present !== true ? 'Aggiunta' : change.after?.present !== true ? 'Rimozione' : 'Modifica';
      return `<li><h4>${text(change.label)}${change.siteLabel ? ` · ${text(change.siteLabel)}` : ''}</h4><p><strong>${kind}</strong></p><div class="version-diff-values"><section><h5>Prima</h5>${value(change.before)}</section><section><h5>Dopo</h5>${value(change.after)}</section></div></li>`;
    }).join('')}</ul>` : `<p>${text(unchanged)}</p>`}</section>`;
}

/** A field has one explicit origin; the adapter offers only permitted same-item choices. */
export function recoveryChoicesMarkup({fields = [], selections = [], versions = [], mode = 'fields', completeVersionId = ''} = {}) {
  const selected = new Map(selections.map(choice => [choice.fieldKey, choice.versionId]));
  return `<section class="version-recovery"><h3>Recupera nella versione di lavoro</h3>
    <p>I campi non selezionati restano quelli correnti. Il recupero richiede un’anteprima e una conferma finale.</p>
    <label>Modalità<select data-recovery-mode aria-label="Modalità di recupero"><option value="fields"${mode === 'fields' ? ' selected' : ''}>Campi da una o più versioni</option><option value="complete"${mode === 'complete' ? ' selected' : ''}>Versione completa</option></select></label>
    ${mode === 'complete' ? `<label>Versione di origine<select data-recovery-complete aria-label="Versione completa di origine"><option value="">Scegli una versione</option>${versions.map(version => `<option value="${text(version.id)}"${version.id === completeVersionId ? ' selected' : ''}${version.available === true ? '' : ' disabled'}>${text(version.label)}</option>`).join('')}</select></label>` :
      fields.map(field => `<div class="version-recovery-field"><label>${text(field.label)}${field.siteLabel ? ` · ${text(field.siteLabel)}` : ''}<select data-recovery-field="${text(field.key)}" aria-label="${text(field.label)}${field.siteLabel ? ` · ${text(field.siteLabel)}` : ''}"><option value="">Conserva il valore corrente</option>${(field.choices || []).map(choice => `<option value="${text(choice.versionId)}"${selected.get(field.key) === choice.versionId && choice.available === true ? ' selected' : ''}${choice.available === true ? '' : ' disabled'}>${text(choice.label)}${choice.available !== true && choice.reason ? ` · ${text(choice.reason)}` : ''}</option>`).join('')}</select></label></div>`).join('')}
    <button type="button" data-recovery-preview>Mostra anteprima rispetto alla corrente</button></section>`;
}

/** Only an explicitly valid provider preview offers confirmation; revisions remain B's gate. */
export function recoveryPreviewMarkup({valid = false, changes = [], dependencies = [], origins = [], message = '', emptyMessage} = {}) {
  return `<section class="version-recovery-preview" aria-label="Anteprima finale del recupero"><h3>Anteprima finale rispetto alla versione corrente</h3>
    ${message ? `<p role="status">${text(message)}</p>` : ''}${versionComparisonMarkup({fromLabel: 'Corrente', toLabel: 'Nuova versione proposta', changes, emptyMessage})}
    ${origins.length ? `<h4>Provenienza dei campi recuperati</h4><ul>${origins.map(origin => `<li>${text(origin.fieldLabel)}${origin.siteLabel ? ` · ${text(origin.siteLabel)}` : ''}: ${text(origin.versionLabel)}</li>`).join('')}</ul>` : ''}
    ${dependencies.length ? `<h4>Dipendenze da verificare</h4><ul>${dependencies.map(dependency => `<li>${text(dependency)}</li>`).join('')}</ul>` : ''}
    <p>La conferma crea una sola nuova versione di lavoro. Storico, genitori e pubblicato restano conservati.</p>
    <button type="button" data-recovery-confirm${valid === true ? '' : ' disabled'}>Conferma e crea una nuova versione</button></section>`;
}
