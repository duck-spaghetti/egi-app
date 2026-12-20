/** Open a retained edition, display source coordinates and submit changes against the displayed heads. */
import {node as element, button} from './fields.js';
import {suggestMapping} from './worksheet-mapping.js';
const pageSize = 50;
const display = value => typeof value === 'string' ? value : JSON.stringify(value);
const cellText = cell => typeof cell.value === 'string' ? cell.value : cell.value_json;
function labelled(title, control) {
  const label = element('label', title + ' ');
  label.append(control);
  return label;
}
const suggestedPathLimit = 32;
function paths(value, path, choices) {
  if (choices.size >= suggestedPathLimit) return;
  if (path.length) choices.set(JSON.stringify(path), {label:JSON.stringify(path), selector:{relative_path:path},
    structured:value !== null && typeof value === 'object'});
  if (value === null || typeof value !== 'object' || path.length >= 32) return;
  for (const key in value) {
    if (choices.size >= suggestedPathLimit) break;
    if (Object.hasOwn(value,key)) paths(value[key], [...path, Array.isArray(value) ? Number(key) : key], choices);
  }
}

export function openWorksheet(root, status) {
  const api = root.dataset.api || '/moderazione/contribuisci/api';
  const byId = id => document.getElementById(id);
  const list = byId('edition-list'), grid = byId('worksheet-data'), container = byId('worksheet-rows');
  const mapper = byId('mapping-fields'), apply = byId('mapping-apply');
  const workspace = root.dataset.endpoint || api + '/preparazioni/' + root.dataset.workspace;
  const editable = root.dataset.editable === 'true';
  const labels = JSON.parse(byId('worksheet-labels').textContent);
  const fields = JSON.parse(byId('worksheet-fields').textContent);
  let editions = [], receipt, page, originals = new Map(), offset = 0, preview, epoch = 0;
  let previewEpoch = 0;
  const pending = new Map();
  const drafts = new Map();
  const savingFields = new Set();
  const mappingEdits = new Map();
  let mappingContext;
  const filter = byId('worksheet-filter');

  async function request(url, body, keyed = true) {
    const options = {};
    let signature;
    if (body) {
      signature = url + JSON.stringify(body);
      if (keyed && !pending.has(signature)) pending.set(signature, crypto.randomUUID());
      options.method = 'POST';
      options.headers = {'Content-Type':'application/json',[root.dataset.tokenHeader || 'X-EGI-Form-Token']:root.dataset.token};
      options.body = JSON.stringify(keyed ? {...body,request_key:pending.get(signature)} : body);
    }
    const response = await fetch(url, options);
    const value = await response.json();
    if (!response.ok) throw new Error(response.status === 409 ?
      'Il foglio è cambiato. Riapri la pagina e verifica le modifiche.' : value.code || 'Richiesta non riuscita.');
    if (signature) pending.delete(signature);
    return value;
  }
  function run(fn) {
    return async event => {
      const control = event?.currentTarget;
      if (control) control.disabled = true;
      try { await fn(); } catch (error) { status.textContent = error.message; }
      finally {
        if (control?.isConnected) control.disabled =
          control === apply ? !preview :
          control === byId('worksheet-prev') ? offset === 0 :
          control === byId('worksheet-next') ? !page || offset + pageSize >= page.total : false;
      }
    };
  }
  function clearPreview() {
    previewEpoch++;
    preview = null;
    if (apply) { apply.disabled = true; byId('mapping-result').textContent = ''; }
  }
  async function loadPage() {
    clearPreview();
    const sequence = ++epoch;
    const data = await request(api + '/edizioni/' + receipt.edition_id + '/righe?offset=' + offset + '&limit=' + pageSize);
    if (sequence !== epoch) return;
    page = data;
    clearPreview();
    render();
  }
  async function openEdition() {
    clearPreview();
    grid.hidden = true;
    const selected = editions.find(item => item.edition_id === list.value);
    if (!selected) { grid.hidden = true; return; }
    const sequence = ++epoch;
    const members = await Promise.all(selected.members.map(async member => [member.member_id,
      await request(api + '/edizioni/' + selected.edition_id + '/membri/' + member.member_id)]));
    if (sequence !== epoch) return;
    receipt = selected; originals = new Map(members); offset = 0;
    const url = new URL(location.href);
    url.searchParams.set('edizione', selected.edition_id);
    history.replaceState(null, '', url);
    await loadPage();
    if (receipt === selected) { grid.dataset.edition = selected.edition_id; grid.hidden = false; }
  }
  async function refreshEditions(id) {
    const generation = ++epoch;
    grid.hidden = true;
    const data = await request(workspace + '/edizioni');
    if (generation !== epoch) return;
    editions = data.editions;
    status.textContent = editions.length ? '' : 'Nessun file associato a questo Foglio.';
    list.replaceChildren(...editions.map(item => new Option(
      new Date(item.received_at).toLocaleString('it-IT') + ' · ' + item.edition_id.slice(0, 8), item.edition_id)));
    if (editions.some(item => item.edition_id === id)) list.value = id;
    await openEdition();
  }
  async function save(row, change) {
    await request(workspace + '/righe', {changes:[{row_id:row.row_id,expected_head:row.head,...change}]});
    await loadPage();
    status.textContent = 'Modifica salvata.';
  }
  function mappingControls() {
    mapper.replaceChildren();
    const member = originals.get(receipt.members[0].member_id);
    let columns;
    if (member.format === 'csv') columns = member.headers.map((label,column) => ({label,selector:{column}}));
    else {
      const choices = new Map();
      for (const row of page.rows) paths(member.records[row.record_no], [], choices);
      for (const selector of Object.values(page.mapping?.fields || {})) {
        if (Array.isArray(selector.relative_path)) {
          const label = JSON.stringify(selector.relative_path);
          choices.set(label,{label,selector});
        }
      }
      columns = Array.from(choices.values());
    }
    const context = receipt.edition_id + '/' + (page.mapping_version || '');
    const newContext = context !== mappingContext;
    if (newContext) {
      mappingEdits.clear();
      mappingContext = context;
    }
    const suggestions = suggestMapping(columns, fields, labels);
    function appendColumn({label,selector}, suggestion) {
      const select = element('select');
      select.append(new Option('Conserva solo nell’originale', ''));
      for (const field of fields) select.append(new Option(labels[field] || field, field));
      const previous = Object.entries(page.mapping?.fields || {}).find(([,s]) =>
        JSON.stringify(s) === JSON.stringify(selector));
      if (previous) select.value = previous[0];
      else if (!page.mapping_version && suggestion) select.value = suggestion;
      select.dataset.selector = JSON.stringify(selector);
      if (mappingEdits.has(select.dataset.selector)) select.value = mappingEdits.get(select.dataset.selector);
      select.addEventListener('change', () => {
        mappingEdits.set(select.dataset.selector, select.value);
        clearPreview();
      });
      mapper.append(labelled(label, select));
    }
    columns.forEach((column, i) => appendColumn(column, suggestions[i]));
    const mappingPanel = byId('mapping');
    const count = suggestions.filter(Boolean).length;
    mappingPanel.querySelector('summary').textContent = !page.mapping_version && count
      ? 'Mappatura suggerita (' + count + ') · Rivedi e conferma'
      : 'Mappa colonne e campi delle righe selezionate';
    if (newContext && !page.mapping_version && count) mappingPanel.open = true;
    if (page.mapping_version && count) {
      const selects = [...mapper.querySelectorAll('select')];
      mapper.append(button('Suggerisci i campi liberi', () => {
        const used = new Set(selects.map(select => select.value).filter(Boolean));
        let added = 0;
        selects.forEach((select, i) => {
          const field = suggestions[i];
          if (field && !select.value && !used.has(field)) {
            select.value = field;
            mappingEdits.set(select.dataset.selector, field);
            used.add(field);
            added++;
          }
        });
        if (added) clearPreview();
        status.textContent = added ? 'Nuovi abbinamenti suggeriti: ' + added : 'Nessun nuovo abbinamento univoco.';
      }));
    }
    if (member.format === 'json') {
      const input = element('input');
      input.placeholder = '["corsi",0,"orario"]';
      mapper.append(labelled('Altro percorso JSON (relativo al record)',input),
        button('Aggiungi percorso',run(async () => {
          const path = JSON.parse(input.value);
          if (!Array.isArray(path) || path.some(key =>
            typeof key !== 'string' && !(Number.isSafeInteger(key) && key >= 0))) throw new Error('Indica chiavi o indici JSON validi.');
          const selector = {relative_path:path};
          if ([...mapper.querySelectorAll('select')].some(select => select.dataset.selector === JSON.stringify(selector))) {
            throw new Error('Percorso già presente.');
          }
          appendColumn({label:JSON.stringify(path),selector});
          clearPreview(); input.value = '';
        })));
    }
  }
  function mappedCell(row, field, cell) {
    const group = element('div');
    const input = element('textarea');
    const key = row.row_id + '/' + field;
    const local = drafts.get(key);
    input.value = local ? local.text : cellText(cell);
    input.addEventListener('input', () => {
      if (input.value === cellText(cell) && !savingFields.has(key)) drafts.delete(key);
      else drafts.set(key, {text:input.value, base:local?.base ?? cellText(cell)});
    });
    if (local && local.base !== cellText(cell)) {
      group.append(element('p','Il valore salvato è cambiato: ' + cellText(cell) + '. Verifica prima di salvare.'));
    }
    input.readOnly = !editable;
    group.append(labelled((labels[field] || field) + (cell.manual ? ' · corretto' : ''),input));
    if (editable) group.append(button('Salva ' + (labels[field] || field), run(async () => {
      const submitted = input.value;
      const edit = typeof cell.value === 'string' ? {value:submitted} : {value_json:submitted};
      savingFields.add(key);
      try {
        await save(row,{cells:{[field]:{...edit,reason:'Correzione dal foglio'}}});
        const latest = drafts.get(key);
        if (latest?.text === submitted) drafts.delete(key);
        else if (latest) latest.base = submitted;
        render(false);
      } finally { savingFields.delete(key); }
    })));
    if (cell.manual && !cell.mapping_locator_id) group.append(element('p','Correzione conservata senza una fonte mappata attiva.'));
    if (cell.conflict) group.append(element('p','Il valore scelto differisce da almeno una fonte.'));
    const evidence = [...(cell.evidence || [])];
    if (cell.original_locator_id && !evidence.some(item => item.locator_id === cell.original_locator_id)) {
      evidence.unshift({locator_id:cell.original_locator_id});
    }
    for (const item of evidence) {
      const id = item.locator_id;
      const kind = id === cell.original_locator_id ? 'originale' : item.role === 'conflicting' ? 'discordante' : 'concordante';
      const quote = item.citation?.quote;
      if (quote) group.append(element('q',quote));
      const read = button('Leggi fonte ' + kind, run(async () => {
        const fact = await request(api + '/fatti/' + id);
        status.textContent = 'Record ' + fact.record_no + ' · ' + display(fact.selector) + ' · ' + (typeof fact.original_value === 'string' ? fact.original_value : fact.original_json);
        if (quote) status.textContent += ' · ' + quote;
      }));
      if (item.proposal_id) read.dataset.proposal = item.proposal_id;
      group.append(read);
    }
    return group;
  }
  function manualField(row) {
    const details = element('details');
    details.append(element('summary','Aggiungi un campo mancante'));
    const select = element('select'), value = element('textarea'), reason = element('input');
    const available = fields.filter(field => !Object.hasOwn(row.cells || {},field));
    for (const field of available) select.append(new Option(labels[field] || field,field));
    if (!available.length) { details.hidden = true; return details; }
    details.append(labelled('Campo',select), labelled('Valore',value), labelled('Motivo della correzione',reason));
    details.append(button('Salva campo aggiunto',run(async () => {
      if (!value.value.trim() || !reason.value.trim()) throw new Error('Indica valore e motivo prima di salvare.');
      await save(row,{cells:{[select.value]:{value:value.value,reason:reason.value.trim()}}});
    })));
    return details;
  }
  function rowCard(row) {
    const source = originals.get(row.member_id), original = source.records[row.record_no];
    const card = element('article'); card.className = 'desk-card'; card.dataset.row = row.row_id;
    const title = element('h2','Offerta · record ' + row.record_no); card.append(title);
    const check = element('input'); check.type = 'checkbox'; check.checked = row.selected; check.disabled = !editable;
    check.addEventListener('change', run(() => { clearPreview(); return save(row,{selected:check.checked}); }));
    card.append(labelled('Selezionata',check), element('p',row.state === 'abandoned' ? 'Accantonata' : 'In revisione'));
    if (source.diagnostics?.[row.record_no]) card.append(element('p',source.diagnostics[row.record_no] === 'missing_name' ?
      'Nome mancante nell’originale' : 'Possibile duplicato nello stesso file'));
    const details = element('details'); details.append(element('summary','Dati originali'));
    if (source.format === 'json') details.append(element('code', JSON.stringify(source.array ?
      [...source.record_path,row.record_no] : source.record_path)));
    const download = element('a','Scarica l’originale');
    download.href = api + '/edizioni/' + receipt.edition_id + '/membri/' + row.member_id + '/originale';
    details.append(element('pre',source.record_json?.[row.record_no] ?? JSON.stringify(original,null,2)),download); card.append(details);
    for (const [field,cell] of Object.entries(row.cells || {})) card.append(mappedCell(row,field,cell));
    if (editable) {
      card.append(manualField(row));
      card.append(button(row.state === 'abandoned' ? 'Riapri offerta' : 'Accantona offerta', run(() =>
        save(row,{state:row.state === 'abandoned' ? 'review' : 'abandoned'}))));
      card.append(button('Aggiungi offerta per questo record', run(async () => {
        await request(api+'/edizioni/'+receipt.edition_id+'/righe',{index_id:row.index_id,record_no:row.record_no});
        await loadPage();
      })));
    }
    return card;
  }
  function render(refreshMapping = true) {
    const term = filter.value.trim().toLocaleLowerCase('it');
    const visible = page.rows.filter(row => {
      const source = originals.get(row.member_id);
      const original = source.record_json?.[row.record_no] ?? JSON.stringify(source.records[row.record_no]);
      const cells = Object.entries(row.cells || {}).map(([field,cell]) => field + ' ' + cellText(cell));
      return !term || [original,...cells,row.state].join(' ').toLocaleLowerCase('it').includes(term);
    });
    container.replaceChildren(...visible.map(rowCard));
    byId('worksheet-count').textContent = visible.length + ' offerte visibili · '+page.total+' totali';
    byId('worksheet-prev').disabled = offset === 0;
    byId('worksheet-next').disabled = offset + pageSize >= page.total;
    if (mapper && refreshMapping) mappingControls();
    root.dispatchEvent(new CustomEvent('worksheet-page',{detail:{page,receipt,originals,request,loadPage}}));
  }
  function mappingRequest() {
    const targets = {};
    for (const select of mapper.querySelectorAll('select')) if (select.value) {
      if (Object.hasOwn(targets,select.value)) throw new Error('Seleziona una sola fonte per ciascun campo.');
      targets[select.value] = JSON.parse(select.dataset.selector);
    }
    const selected = page.rows.filter(row => row.selected && row.index_id === receipt.members[0].index_id);
    if (!selected.length) throw new Error('Seleziona almeno una riga della pagina.');
    return {mapping:{edition_id:receipt.edition_id,index_id:receipt.members[0].index_id,fields:targets},
      selected_heads:Object.fromEntries(selected.map(row => [row.row_id,row.head]))};
  }
  byId('mapping-preview')?.addEventListener('click',run(async () => {
    clearPreview();
    const body = mappingRequest(), generation = previewEpoch, version = page.mapping_version;
    const result = await request(workspace+'/mappatura/anteprima',body,false);
    if (generation !== previewEpoch) return;
    byId('mapping-result').textContent = result.rows.map(row => {
      const changes = Object.entries(row.cells).map(([field,cell]) =>
        (labels[field] || field) + ' = ' + cellText(cell) + (cell.manual && !cell.mapping_locator_id ? ' (correzione conservata senza fonte mappata)' : '') +
        (cell.conflict ? ' (fonte discordante)' : ''));
      const prior = page.rows.find(item => item.row_id === row.row_id);
      for (const field of Object.keys(prior?.cells || {})) {
        if (!Object.hasOwn(row.cells,field)) changes.push((labels[field] || field) +
          (Object.hasOwn(body.mapping.fields,field) ? ' · percorso assente' : ' · mappatura rimossa'));
      }
      return 'Record ' + row.record_no + ' · ' + changes.join(' · ');
    }).join('\n');
    preview = {...body,mapping_version:version}; apply.disabled = false;
  }));
  apply?.addEventListener('click',run(async () => {
    if (!preview) return;
    await request(workspace+'/mappatura',preview);
    await loadPage(); status.textContent = 'Mappatura applicata.';
  }));
  filter.addEventListener('input',() => { if (page) render(false); });
  byId('worksheet-prev').addEventListener('click',run(async () => { offset=Math.max(0,offset-pageSize); await loadPage(); }));
  byId('worksheet-next').addEventListener('click',run(async () => { offset+=pageSize; await loadPage(); }));
  list.addEventListener('change',run(openEdition));
  root.addEventListener('edition-registered',event => refreshEditions(event.detail.edition_id).catch(error => { status.textContent=error.message; }));
  refreshEditions(new URL(location.href).searchParams.get('edizione')).catch(error => { status.textContent=error.message; });
}
