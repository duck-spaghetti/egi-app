/** Preview literal input and confirm one idempotent private submission in the chosen preparation. */
import {reconnectLocalSession} from './local-request.js';

const root = document.getElementById('manual-intake');
if (root) {
  const form = root.querySelector('form'), preview = root.querySelector('#manual-preview');
  const confirm = root.querySelector('#manual-confirm'), edit = root.querySelector('#manual-edit');
  const status = root.querySelector('#manual-status');
  const reconnect = root.querySelector('#manual-reconnect');
  reconnect.addEventListener('click', async () => {
    reconnect.disabled = true;
    try { await reconnectLocalSession(); reconnect.hidden = true; status.textContent = 'Sessione ricollegata. Puoi riprovare l’invio senza cambiare i dati.'; }
    catch (error) { status.textContent = error.message; }
    finally { reconnect.disabled = false; }
  });
  let fields, key, dirty = false, uncertain = false, sending = false;
  form.addEventListener('input', () => { dirty = true; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    fields = Object.fromEntries(new FormData(form)); key = crypto.randomUUID();
    const list = preview.querySelector('dl'); list.replaceChildren();
    for (const [name, value] of Object.entries(fields)) {
      if (!value) continue;
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = form.elements[name].closest('label').firstChild.textContent;
      dd.textContent = value; dd.style.whiteSpace = 'pre-wrap'; list.append(dt, dd);
    }
    preview.hidden = false; form.hidden = true;
  });
  edit.addEventListener('click', () => { if (!uncertain && !sending) { preview.hidden = true; form.hidden = false; } });
  confirm.addEventListener('click', async () => {
    if (sending || root.dataset.readonly === 'true') return;
    sending = true; confirm.disabled = true; edit.disabled = true;
    try {
      const response = await fetch(root.dataset.endpoint, {method:'POST', headers:{'Content-Type':'application/json',
        'X-EGI-Local-Token':document.querySelector('meta[name="egi-local-token"]').content}, body:JSON.stringify({fields,request_key:key})});
      if (!response.ok) {
        uncertain = response.status >= 500;
        reconnect.hidden = response.status !== 401;
        throw new Error(response.status === 401 ? 'Sessione scaduta: conserva i dati e ricollega la sessione.' : 'Invio non riuscito. I dati restano nell’anteprima.');
      }
      await response.json(); dirty = false; uncertain = false;
      status.textContent = 'Servizio inviato alla moderazione di questa preparazione. Nessuna pubblicazione effettuata.';
      preview.hidden = true; form.reset();
    } catch (error) {
      if (!(error instanceof Error)) uncertain = true;
      // A transport failure may have committed; retry the identical key/body before editing.
      if (error instanceof TypeError) uncertain = true;
      status.textContent = error.message + (uncertain ? ' Riprova lo stesso invio per recuperarne la ricevuta.' : '');
      confirm.textContent = 'Riprova invio';
    } finally { sending = false; confirm.disabled = false; edit.disabled = uncertain; }
  });
  window.addEventListener('beforeunload', event => { if (dirty || sending || uncertain) { event.preventDefault(); event.returnValue = ''; } });
  document.addEventListener('click', event => {
    if ((dirty || sending || uncertain) && event.target.closest('a[href]') && !window.confirm('Lasciare la pagina? I dati compilati non saranno conservati nel browser.')) event.preventDefault();
  }, true);
}
