/** Open a retained edition, display source coordinates and submit changes against the displayed heads. */
const api = '/moderazione/contribuisci/api';
const pageSize = 50;
const labels = {name:'Nome', description:'Descrizione', original_language:'Lingua', delivery_mode:'Modalità',
  organization_name:'Organizzazione (letterale)', category_label:'Categoria (letterale)', address:'Indirizzo',
  scope:'Ambito', course:'Corso', contacts:'Contatti', cost_state:'Costo', cost_note:'Nota sul costo', schedules:'Orari'};
const display = value => typeof value === 'string' ? value : JSON.stringify(value);
function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text, action) {
  const node = element('button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function labelled(title, control) {
  const label = element('label', title + ' ');
  label.append(control);
  return label;
}
function paths(value, path, choices) {
  if (path.length) choices.set(JSON.stringify(path), {label:JSON.stringify(path), selector:{relative_path:path}});
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) paths(child, [...path, Array.isArray(value) ? Number(key) : key], choices);
  }
}

export function openWorksheet(root, status) {
  const byId = id => document.getElementById(id);
  const list = byId('edition-list'), grid = byId('worksheet-data'), container = byId('worksheet-rows');
  const mapper = byId('mapping-fields'), apply = byId('mapping-apply');
  const workspace = api + '/preparazioni/' + root.dataset.workspace;
  const editable = root.dataset.editable === 'true';
  const fields = JSON.parse(byId('worksheet-fields').textContent);
  let editions = [], receipt, page, originals = new Map(), offset = 0, preview, epoch = 0;
  const pending = new Map();
  const drafts = new Map();
  const filter = byId('worksheet-filter');

  async function request(url, body, keyed = true) {
    const options = {};
    let signature;
    if (body) {
      signature = url + JSON.stringify(body);
      if (keyed && !pending.has(signature)) pending.set(signature, crypto.randomUUID());
      options.method = 'POST';
      options.headers = {'Content-Type':'application/json','X-EGI-Form-Token':root.dataset.token};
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
    preview = null;
    if (apply) { apply.disabled = true; byId('mapping-result').textContent = ''; }
  }
  async function loadPage() {
    const sequence = ++epoch;
    const data = await request(api + '/edizioni/' + receipt.edition_id + '/righe?offset=' + offset + '&limit=' + pageSize);
    if (sequence !== epoch) return;
    page = data;
    clearPreview();
    render();
  }
  async function openEdition() {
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
      columns = Array.from(choices.values());
    }
    for (const {label,selector} of columns) {
      const select = element('select');
      select.append(new Option('Conserva solo nell’originale', ''));
      for (const field of fields) select.append(new Option(labels[field] || field, field));
      const previous = Object.entries(page.mapping?.fields || {}).find(([,s]) =>
        JSON.stringify(s) === JSON.stringify(selector));
      if (previous) select.value = previous[0];
      else if (fields.includes(label)) select.value = label;
      select.dataset.selector = JSON.stringify(selector);
      select.addEventListener('change', clearPreview);
      mapper.append(labelled(label, select));
    }
  }
  function mappedCell(row, field, cell) {
    const group = element('div');
    const input = element('textarea');
    const key = row.row_id + '/' + field;
    const local = drafts.get(key);
    input.value = local ? local.text : display(cell.value);
    input.addEventListener('input', () => {
      if (input.value === display(cell.value)) drafts.delete(key);
      else drafts.set(key, {text:input.value, base:local?.base ?? display(cell.value)});
    });
    if (local && local.base !== display(cell.value)) {
      group.append(element('p','Il valore salvato è cambiato: ' + display(cell.value) + '. Verifica prima di salvare.'));
    }
    input.readOnly = !editable;
    group.append(labelled((labels[field] || field) + (cell.manual ? ' · corretto' : ''),input));
    if (editable) group.append(button('Salva ' + (labels[field] || field), run(async () => {
      let value = input.value;
      if (typeof cell.value !== 'string') value = JSON.parse(value);
      await save(row,{cells:{[field]:{value,reason:'Correzione dal foglio'}}});
      drafts.delete(key);
      render(false);
    })));
    if (cell.conflict) group.append(element('p','Il valore scelto differisce da almeno una fonte.'));
    const evidence = new Map((cell.evidence || []).map(item => [item.locator_id,item]));
    if (cell.original_locator_id && !evidence.has(cell.original_locator_id)) evidence.set(cell.original_locator_id,{});
    for (const [id,item] of evidence) {
      const kind = id === cell.original_locator_id ? 'originale' : item.role === 'conflicting' ? 'discordante' : 'concordante';
      group.append(button('Leggi fonte ' + kind, run(async () => {
        const fact = await request(api + '/fatti/' + id);
        status.textContent = 'Record ' + fact.record_no + ' · ' + display(fact.selector) + ' · ' + display(fact.original_value);
      })));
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
    check.addEventListener('change', run(() => save(row,{selected:check.checked})));
    card.append(labelled('Selezionata',check), element('p',row.state === 'abandoned' ? 'Accantonata' : 'In revisione'));
    if (source.diagnostics?.[row.record_no]) card.append(element('p',source.diagnostics[row.record_no] === 'missing_name' ?
      'Nome mancante nell’originale' : 'Possibile duplicato nello stesso file'));
    const details = element('details'); details.append(element('summary','Dati originali'));
    if (source.format === 'json') details.append(element('code', JSON.stringify(source.array ?
      [...source.record_path,row.record_no] : source.record_path)));
    const download = element('a','Scarica l’originale');
    download.href = api + '/edizioni/' + receipt.edition_id + '/membri/' + row.member_id + '/originale';
    details.append(element('pre',JSON.stringify(original,null,2)),download); card.append(details);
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
      return !term || JSON.stringify([source.records[row.record_no],row.cells,row.state]).toLocaleLowerCase('it').includes(term);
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
    if (!selected.length || !Object.keys(targets).length) throw new Error('Seleziona le righe della pagina e almeno un campo.');
    return {mapping:{edition_id:receipt.edition_id,index_id:receipt.members[0].index_id,fields:targets},
      selected_heads:Object.fromEntries(selected.map(row => [row.row_id,row.head]))};
  }
  byId('mapping-preview')?.addEventListener('click',run(async () => {
    clearPreview();
    const body = mappingRequest();
    const result = await request(workspace+'/mappatura/anteprima',body,false);
    byId('mapping-result').textContent = result.rows.map(row => {
      const changes = Object.entries(row.cells).map(([field,cell]) =>
        (labels[field] || field) + ' = ' + display(cell.value) + (cell.conflict ? ' (fonte discordante)' : ''));
      return 'Record ' + row.record_no + ' · ' + changes.join(' · ');
    }).join('\n');
    preview = {...body,mapping_version:page.mapping_version}; apply.disabled = false;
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
