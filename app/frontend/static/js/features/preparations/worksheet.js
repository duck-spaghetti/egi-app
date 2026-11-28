/** Upload an original file with an idempotent delivery key bound to the current form. */
import {attachDrafts} from './worksheet-drafts.js';
import {openWorksheet} from './worksheet-grid.js';

const root = document.getElementById('worksheet');
const endpoint = '/moderazione/contribuisci/api/preparazioni/' + root.dataset.workspace;
const status = document.getElementById('edition-status');
const upload = document.getElementById('edition-upload');
attachDrafts(root);
openWorksheet(root, status);
let delivery;
upload?.addEventListener('change', () => { delivery = undefined; });
upload?.addEventListener('submit', async event => {
  event.preventDefault();
  const controls = upload.elements;
  const file = controls.file.files[0];
  const json = file.name.toLowerCase().endsWith('.json') || file.type === 'application/json';
  const button = upload.querySelector('button');
  button.disabled = true;
  try {
    const options = json ? {record_path: JSON.parse(controls.record_path.value || '[]')} : {
      encoding: controls.encoding.value, delimiter: controls.delimiter.value === 'tab' ? '\t' : controls.delimiter.value};
    if (controls.complete.checked) {
      if (!controls.scope.value.trim()) throw new Error('Indica l’ambito coperto dall’edizione.');
      Object.assign(options,{complete:true, source_id:root.dataset.source, scope:controls.scope.value.trim()});
    }
    delivery ??= crypto.randomUUID();
    const response = await fetch(endpoint + '/edizioni',{method:'POST',body:file,headers:{
      'Content-Type':json?'application/json':'text/csv', 'X-EGI-Request-Key':delivery,
      'X-EGI-Form-Token':root.dataset.token, 'X-EGI-Edition-Options':encodeURIComponent(JSON.stringify(options))}});
    const value = await response.json();
    if (!response.ok) throw new Error(value.code + (Number.isInteger(value.record_no) ? ' · record '+value.record_no : ''));
    status.textContent = 'File registrato. Ricevuta '+value.receipt_id;
    root.dispatchEvent(new CustomEvent('edition-registered',{detail:value}));
  } catch (error) {
    status.textContent = 'Caricamento non riuscito. '+error.message;
  } finally {
    button.disabled = false;
  }
});
if (upload) upload.querySelector('button[type=submit]').disabled = false;
