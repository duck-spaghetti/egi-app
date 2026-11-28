/** The worksheet, stage queues and admin notifications share private revision-pinned reads. */
const root = document.querySelector('#stage-review');
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const stage = $('queue-filter').elements.stage;
const names = Object.fromEntries([...stage.options].map(o => [o.value, o.text]));
const base = '/moderazione/revisione';
const selection = new Map();
const receiptKeys = new Map();
let offset = 0, adminOffset = 0, peer, epoch = 0;
stage.value = query.get('stage') || '';
function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function label(title, node) { node.setAttribute('aria-label', title); const wrap = el('label', title + ' '); wrap.append(node); return wrap; }
function options(values) {
  const node = el('select');
  for (const [k,v] of Object.entries(values)) node.append(new Option(v,k));
  return node;
}
function run(fn) {
  return async event => {
    event.preventDefault();
    const button = event.currentTarget;
    button.disabled = true;
    try { await fn(); } catch (error) { $('review-status').textContent = error.message; }
    finally { if (button.id !== 'review-prev' && button.id !== 'review-next') button.disabled = false; }
  };
}
function button(title, fn) { const b = el('button', title); b.type = 'button'; b.onclick = run(fn); return b; }
async function api(path, body) {
  const response = await fetch(path, body ? {method:'POST',headers:{'Content-Type':'application/json',
    'X-EGI-Form-Token':root.dataset.token},body:JSON.stringify(body)} : {});
  if (!response.ok) {
    const failure = await response.json();
    const reasons = {outstanding_moderation:'Risolvi i casi aperti prima della consegna.',
      update_draft_required:'Prepara una bozza di aggiornamento per questa offerta pubblicata.',
      updated_revision_required:'Associa una nuova revisione canonica alle modifiche del foglio.'};
    const message = reasons[failure.code] || (response.status === 409 ? 'La revisione è cambiata. Ricarica la selezione.' :
      'Operazione non riuscita ('+failure.code+').');
    throw Error((failure.row_id ? 'Riga '+failure.row_id.slice(0,8)+' · ' : '') + message);
  }
  return response.json();
}
function key(body) {
  const text = JSON.stringify(body);
  if (!receiptKeys.has(text)) receiptKeys.set(text, crypto.randomUUID());
  return receiptKeys.get(text);
}
function target(row) { return {edition_id:row.edition_id,row_id:row.row_id,row_head:row.row_head,review_version:row.review_version}; }
function bound(row) { return {...target(row),service_id:row.service_id,revision_id:row.revision_id}; }
function title(row) { return row.offering_name || row.cells.name?.value || 'Offerta'; }
function count() {
  const b = $('ready-confirm').querySelector('button');
  b.textContent = 'Consegna selezione (' + selection.size + ')'; b.disabled = selection.size === 0;
}
function facts(row) {
  const node = el('section');
  node.append(el('h3',title(row)), el('p',row.source_name + ' · record ' + row.record_no));
  for (const [field,cell] of Object.entries(row.cells)) {
    const display = row.display[field];
    const item = el('details'); item.append(el('summary',field + ' · ' + (display.value ?? 'null')));
    for (const [i,ev] of (cell.evidence || []).entries()) item.append(el('p',ev.role + ' · ' + (display.evidence[i] ?? 'null')));
    node.append(item);
  }
  for (const d of row.diagnostics) node.append(el('p',d.code + ' · ' + d.field));
  return node;
}
async function refresh(message) { await load(); $('review-status').textContent = message; }
function compare(left, right) {
  const panel = $('paired'); panel.hidden = false; panel.replaceChildren(el('h2','Confronto delle fonti'));
  const fields = el('div'); fields.className = 'desk-inline'; fields.append(facts(left),facts(right)); panel.append(fields);
  if (left.review_version && right.review_version) {
    const action = options({keep_distinct:'Mantieni distinte',merge_into:'Unisci la prima nella seconda',defer:'Rimanda',corroborate:'Conferma con la seconda fonte'});
    const reason = el('textarea'); reason.maxLength = 700;
    panel.append(label('Decisione',action),label('Riscontro e motivo',reason),button('Registra confronto',async () => {
      await api(base+'/confronto',{left:bound(left),right:bound(right),action:action.value,reason:reason.value});
      peer = undefined; panel.hidden = true; await refresh('Confronto registrato.');
    }));
  }
  panel.append(button('Chiudi confronto',() => { peer = undefined; panel.hidden = true; }));
  panel.scrollIntoView({block:'nearest'});
}
function schedules(row) {
  const section = el('section');
  const cell = row.cells.schedules || {};
  for (const evidence of cell.evidence || []) {
    if (evidence.role !== 'supporting' || !evidence.proposal_id || !evidence.citation) continue;
    const details = el('details'), claim = evidence.accepted_value || {};
    details.append(el('summary',claim.course || claim.scope),el('q',evidence.citation.quote));
    const existing = new Map();
    const weekdays = ['Lun','Mar','Mer','Gio','Ven','Sab','Dom'].map((day,i) => {
      const input = el('input'); input.type = 'checkbox'; input.value = i+1;
      const select = options({'':'Nuovo intervallo'}); existing.set(i+1,select);
      details.append(label(day,input),label('Intervallo '+day,select)); return input;
    });
    let loaded = false;
    details.addEventListener('toggle',async () => {
      if (loaded || !details.open) return;
      try {
        const {body} = await api(base+'/offerte/'+row.service_id+'/revisioni/'+row.revision_id);
        if (!body) throw Error('La bozza è cambiata.');
        for (const s of body.schedules || []) for (const day of s.days || []) for (const i of day.intervals || []) {
          const claims = (body.offering_facts || []).filter(f => f.interval_id === i.component_id).map(f => f.label);
          existing.get(day.weekday)?.append(new Option([i.opens+'–'+i.closes,s.scope,...claims].join(' · '),i.component_id));
        }
        loaded = true;
      } catch (error) { $('review-status').textContent = error.message; }
    });
    const relation = options({supporting:'Sostiene',contradicting:'Discorda',contextual:'Contestualizza'});
    const opens = el('input'), closes = el('input'), reason = el('input'), permit = el('input'), uncertain = el('input');
    opens.type = closes.type = 'time'; permit.type = uncertain.type = 'checkbox';
    uncertain.disabled = claim.scope === 'office';
    details.append(label('Relazione con l’intervallo',relation),label('Inizio',opens),label('Fine',closes),label('Riscontro orario',reason),
      label('Associazione al corso incerta',uncertain),label('Autorizzo la divulgazione del passaggio',permit),button('Conferma intervalli per questa offerta',async () => {
        await api(base+'/orari',{...target(row),revision_id:row.revision_id,proposal_id:evidence.proposal_id,
          weekdays:weekdays.filter(input => input.checked).map(input => Number(input.value)),opens:opens.value,
          closes:closes.value,reason:reason.value,permit_excerpt:permit.checked,relation:relation.value,uncertain:uncertain.checked,
          existing:Object.fromEntries(weekdays.filter(input => input.checked && existing.get(Number(input.value)).value)
            .map(input => [input.value,existing.get(Number(input.value)).value]))});
        await refresh('Intervalli e citazione associati alla bozza.');
      }));
    section.append(details);
  }
  return section;
}
function card(row) {
  const node = el('article'); node.className = 'desk-card'; node.dataset.row = row.row_id;
  node.append(facts(row));
  if (row.handoff_id) {
    const reason = el('input');
    node.append(el('p','Consegnata'),label('Motivo della riapertura', reason),button('Riapri revisione',async () => {
      const b = {edition_id:row.edition_id,row_id:row.row_id,handoff_id:row.handoff_id,reason:reason.value};
      await api(base+'/riapri',{...b,request_key:key(b)}); await refresh('Riapertura registrata.');
    })); return node;
  }
  node.append(button(peer ? 'Confronta con la prima offerta' : 'Scegli per confronto', async () => {
    if (peer && peer.row_id !== row.row_id) { compare(peer,row); return; }
    peer = row; await refresh('Prima offerta scelta. Seleziona la seconda anche da un altro lotto.');
  }));
  const worksheet = '/moderazione/contribuisci/api';
  node.append(button('Separa una nuova offerta dal record', async () => {
    const b = {index_id:row.index_id,record_no:row.record_no};
    await api(worksheet+'/edizioni/'+row.edition_id+'/righe',{...b,request_key:key({...b,origin:row.row_id})});
    await refresh('Nuova offerta creata per lo stesso originale.');
  }));
  const search = el('input'), candidates = el('div');
  const create = el('a','Crea una bozza di offerta'); create.href = '/moderazione/servizi/nuovo';
  create.target = '_blank'; create.rel = 'noopener'; node.append(create);
  if (row.service_id) {
    const edit = el('a','Verifica o modifica la bozza associata');
    edit.href = '/moderazione/servizio/'+row.service_id; edit.target = '_blank'; edit.rel = 'noopener'; node.append(edit);
  }
  node.append(label('Cerca offerta canonica per nome', search), button('Cerca', async () => {
    const {items} = await api(base+'/offerte?'+new URLSearchParams({q:search.value}));
    candidates.replaceChildren();
    if (!items.length) candidates.append(el('p','Nessuna corrispondenza.'));
    for (const s of items) candidates.append(button(s.name + ' · ' + s.service_id.slice(0,8), async () => {
      const preview = await api(base+'/offerte/'+s.service_id+'/revisioni/'+s.revision_id);
      if (!preview.body) throw Error('La bozza è cambiata. Ripeti la ricerca.');
      const summary = el('section'); summary.append(el('h3',s.name),el('p','Revisione '+s.revision_id));
      for (const [field,value] of Object.entries(preview.body)) {
        if (field !== 'evidence') summary.append(el('p',field+' · '+JSON.stringify(value)));
      }
      summary.append(button('Associa la revisione mostrata',async () => {
        await api(base+'/associa',{...target(row),service_id:s.service_id,revision_id:s.revision_id});
        await refresh('Associata alla revisione scelta.');
      }));
      candidates.replaceChildren(summary);
    }));
  }),candidates);
  if (!row.review_version) return node;
  node.append(schedules(row));
  for (const c of row.cases) node.append(el('p',(names[c.stage] || c.stage) + ' · ' + c.field + ' · ' + c.decision + (c.note ? ' · '+c.note : '')));
  const area = options(Object.fromEntries(Object.entries(names).filter(([k]) => k))); area.value = stage.value || 'identity';
  const field = el('input'), reason = el('input');
  const decision = options({open:'Apri',resolved:'Risolvi',defer:'Rimanda',accept_gap:'Accetta lacuna',replace_human:'Sostituisci correzione motivata',abandon:'Accantona'});
  node.append(label('Fase',area),label('Campo o intervallo',field),label('Esito',decision),label('Motivo',reason),button('Registra decisione',async () => {
    await api(base+'/decisione',{...target(row),stage:area.value,field:field.value,action:decision.value,reason:reason.value});
    await refresh('Decisione registrata.');
  }));
  const check = el('input'); check.type = 'checkbox'; check.checked = selection.has(row.row_id);
  check.onchange = () => { if (check.checked) selection.set(row.row_id,{...target(row),revision_id:row.revision_id}); else selection.delete(row.row_id); count(); };
  node.append(label('Consegna questa revisione con le lacune indicate',check));
  return node;
}
async function history() {
  if (!$('handoffs')) return;
  const {items} = await api(base+'/consegne?offset='+adminOffset);
  if (!adminOffset) $('handoffs').replaceChildren();
  for (const h of items) $('handoffs').append(el('p',h.revision_id+' · '+(h.reopen_reason ? 'Riaperta · '+h.reopen_reason : 'Pronta')+
    ' · '+h.accepted_gaps.map(g => g.code+' '+g.field).join(', ')+(h.note ? ' · '+h.note : '')));
  $('more-handoffs').hidden = items.length < 40;
}
async function load() {
  const seq = ++epoch, p = new URLSearchParams({offset});
  if (stage.value) p.set('stage',stage.value);
  if (query.has('edition')) p.set('edition',query.get('edition'));
  const id = query.get('row');
  $('review-batch').hidden = !id || !query.has('edition');
  const picked = query.getAll('selected');
  const selectedQuery = new URLSearchParams();
  for (const row of picked) selectedQuery.append('row',row);
  const {items} = await api(picked.length ? base+'/selezione?'+selectedQuery :
    id ? base+'/selezione?row='+encodeURIComponent(id) : base+'/righe?'+p);
  if (picked.length) {
    for (const r of items) {
      if (r.review_version && r.selected && !r.handoff_id)
        selection.set(r.row_id,{...target(r),revision_id:r.revision_id});
    }
    query.delete('selected');
  }
  if (seq !== epoch) return;
  $('stage-rows').replaceChildren(...items.map(card));
  $('review-prev').disabled = !offset; $('review-next').disabled = Boolean(id) || items.length < 40;
  if (!items.length) $('stage-rows').append(el('p','Nessuna offerta in questa vista.'));
  adminOffset = 0; await history(); count();
}
$('review-global').onclick = run(async () => {
  query.delete('edition'); query.delete('selected'); query.delete('row'); offset=0;
  window.history.replaceState(null,'',base); await load();
});
$('review-batch').onclick = run(async () => {
  query.delete('row'); offset=0; window.history.replaceState(null,'',base+'?'+query); await load();
});
$('queue-filter').onsubmit = run(async () => { offset=0; query.delete('row'); await load(); });
$('review-prev').onclick = run(async () => { offset=Math.max(0,offset-40); await load(); });
$('review-next').onclick = run(async () => { offset+=40; await load(); });
if ($('more-handoffs')) $('more-handoffs').onclick = run(async () => { adminOffset+=40; await history(); });
$('ready-confirm').onsubmit = run(async () => {
  const b = {rows:[...selection.values()],note:$('ready-confirm').elements.note.value};
  const {items} = await api(base+'/pronte',{...b,request_key:key(b)});
  selection.clear(); await refresh(items.length+' revisioni consegnate.');
});
load().catch(error => { $('review-status').textContent = error.message; });
