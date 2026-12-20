/** Reuse the complete retained worksheet over authorized preparation snapshots, in memory only. */
import {createSheet} from './sheet.mjs';
import {initialState,fields} from './model.mjs';
import {readonlyPhases,phaseColumns,phaseNotes} from './readonly-phases.mjs';
import {readonlySheetAction} from './readonly-policy.mjs';

const root = document.querySelector('[data-complete-sheet]');
if (root) {
  const status = root.querySelector('[data-sheet-status]'), mount = root.querySelector('[data-sheet-mount]');
  const search = root.querySelector('[data-sheet-search]');
  const dialog = document.getElementById('dialog');
  // The retained controller locks main controls during filter previews, excluding its body-level dialog.
  document.body.append(dialog);
  function closeDialog(back = false) {
    document.dispatchEvent(new CustomEvent('dialog-dismissing', {detail:{back}}));
    dialog.close();
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
  const s = initialState();
  Object.assign(s, {step:3,created:true,title:root.dataset.title,rows:[],headers:[],mapping:{},organizations:[],geocoderConnected:false});
  let phase = 3;
  const phaseState = new Map();
  const phases = root.querySelector('[data-sheet-phases]');
  function showPhases() {
    phases.innerHTML = readonlyPhases.map((item,index) => `<button type="button" data-sheet-phase="${item.index}" ${item.index === phase ? 'aria-current="step"' : ''}><span>${index+1}</span>${esc(item.label)}</button>`).join('');
    root.querySelector('[data-sheet-phase-note]').textContent = phaseNotes[phase];
  }
  phases.addEventListener('click', event => {
    const control = event.target.closest('[data-sheet-phase]');
    if (!control || !sheet) return;
    closeDialog();
    phaseState.set(phase,s.sheetUI); phase = Number(control.dataset.sheetPhase);
    s.sheetUI = phaseState.get(phase) || {selection:[],source:'raw:'+phaseColumns(s.headers,phase)[0],hiddenColumns:s.headers.filter(key => !phaseColumns(s.headers,phase).includes(key)).map(key => 'raw:'+key)};
    showPhases(); render();
  });
  function fitWorkspace() {
    root.style.setProperty('--sheet-top', Math.max(0,root.getBoundingClientRect().top + window.scrollY)+'px');
  }
  const layoutObserver = new ResizeObserver(fitWorkspace);
  layoutObserver.observe(document.querySelector('.egi-workspace-toolbar'));
  window.addEventListener('resize', fitWorkspace); fitWorkspace();
  let sheet, query = '', filtered = [], timer, errorTimer;
  const abort = new AbortController();
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  showPhases();
  function toast(message) {
    const node = document.getElementById('toast'); node.textContent = message; node.classList.add('visible');
    clearTimeout(errorTimer); errorTimer = setTimeout(() => node.classList.remove('visible'), 4000);
  }
  function button(label, action, className = '', attributes = '') {
    const disabled = !readonlySheetAction(action);
    return `<button type="button" class="${esc(className)}" data-action="${esc(action)}" ${attributes} ${disabled ? 'disabled title="Sola lettura: operazione di modifica disabilitata"' : ''}>${label}</button>`;
  }
  function modal(title, body, footer = '', options = {}) {
    if (dialog.open) closeDialog(); dialog.classList.toggle('floating-dialog', Boolean(options.floating));
    dialog.innerHTML = `<header><h2>${esc(title)}</h2>${button('Chiudi','close')}</header><div class="dialog-body">${body}</div><footer>${footer || button('Chiudi','close')}</footer>`;
    dialog.showModal();
  }
  function render() {
    if (!sheet) return;
    const grid = root.querySelector('.wand-scroll');
    const position = grid ? {left:grid.scrollLeft,top:grid.scrollTop} : null;
    sheet.releaseGrid(); mount.innerHTML = sheet.view(false);
    const controls = mount.querySelector('.worksheet-controls');
    for (const [selector,label] of [['.wand-selection','Selezione'],['.column-creation-tools','Trasformazioni']]) {
      const node = controls?.querySelector(selector);
      if (!node) continue;
      const menu = document.createElement('details'); menu.className='complete-sheet-tool-menu';
      const heading = document.createElement('summary'); heading.textContent=label;
      menu.append(heading,node); controls.append(menu);
    }
    controls?.querySelectorAll(':scope>details').forEach(menu => {
      const summary=menu.querySelector(':scope>summary');
      const panel=document.createElement('div'); panel.className='complete-sheet-popover';
      [...menu.childNodes].filter(node => node !== summary).forEach(node => panel.append(node)); menu.append(panel);
    });
    sheet.bindHorizontalScrollbar();
    const next = root.querySelector('.wand-scroll');
    if (position && next) { next.scrollLeft=position.left; next.scrollTop=position.top; }
    updateCount();
  }
  function updateCount() {
    const count = sheet?.visibleRows().length ?? s.rows.length;
    status.textContent = `${count} righe visibili su ${s.rows.length} · ${s.headers.length} colonne disponibili · sola lettura`;
  }
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  }
  function viewInput(element) {
    return element === search || dialog.contains(element) || element.matches('[data-sheet-check-row],[data-manage-column],[data-col-filter],[data-col-query],[data-col-sort],#column-filter-query,#column-filter-value,#column-filter-mode,#column-name,#column-move-target,.worksheet-horizontal-rail input');
  }
  const inside = element => root.contains(element) || dialog.contains(element) || Boolean(element.closest('.cell-context-menu,.worksheet-horizontal-rail'));
  // These listeners run before the legacy controller: disabled data controls cannot be re-enabled to write.
  for (const kind of ['input','change']) document.addEventListener(kind, event => {
    if (inside(event.target) && event.target.closest('input,textarea,select') && !viewInput(event.target)) { event.stopImmediatePropagation(); event.preventDefault(); }
  }, true);
  document.addEventListener('keydown', event => {
    if (inside(event.target) && !viewInput(event.target) && (['Delete','Backspace'].includes(event.key) || (event.ctrlKey || event.metaKey) && ['v','z','y'].includes(event.key.toLowerCase()))) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener('click', event => {
    if (!inside(event.target)) return;
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    event.preventDefault();
    if (action === 'close' || action === 'dialog-back') { closeDialog(action === 'dialog-back'); return; }
    if (!readonlySheetAction(action)) { toast('Sola lettura: operazione di modifica disabilitata.'); return; }
    try { sheet?.handle(action); updateCount(); } catch (error) { toast(error.message); }
  });
  search.addEventListener('input', () => {
    clearTimeout(timer); timer = setTimeout(() => {
      query = search.value.toLocaleLowerCase('it');
      filtered = s.rows.filter(row => !query || row.searchText.includes(query)); sheet?.refreshSearch(); updateCount();
    }, 150);
  });
  window.addEventListener('pagehide', () => { abort.abort(); sheet?.releaseGrid(); layoutObserver.disconnect(); }, {once:true});
  async function load() {
    let offset = 0, total = null, revision;
    const records = [], headers = new Set();
    do {
      const response = await fetch(root.dataset.endpoint + '?offset=' + offset + '&limit=100', {signal:abort.signal,cache:'no-store'});
      if (!response.ok) throw Error('Dati del Foglio non disponibili. Ricarica la stessa preparazione.');
      const data = await response.json();
      if (data.preparation_id !== root.dataset.preparation || data.offset !== offset || !Array.isArray(data.rows) || data.rows.length > 100) throw Error('Contesto del Foglio non valido.');
      if (total !== null && (total !== data.total || revision !== data.metadata_revision)) throw Error('La preparazione è cambiata durante la lettura. Ricarica il Foglio.');
      total = data.total; revision = data.metadata_revision;
      for (const item of data.rows) { Object.keys(item.cells).forEach(key => headers.add(key)); records.push(item); }
      if (!data.rows.length && offset < total) throw Error('Caricamento incompleto: nessuna riga viene presentata come completa.');
      offset += data.rows.length; status.textContent = `Lettura della preparazione: ${offset} di ${total} schede…`;
    } while (offset < total);
    s.headers = [...headers];
    s.rows = records.map((item, index) => {
      const raw = s.headers.map(key => item.cells[key] ?? '');
      return freeze({id:index+1,item_id:item.item_id,version:item.version,raw,values:{...Object.fromEntries(Object.keys(fields).map(key => [key,''])),name:item.cells['Lavoro · name'] || ''},
        evidence:{},manual:[],ready:false,incomplete:false,mergedInto:null,geo:null,category:'',geoAccepted:false,categoryAccepted:false,searchText:raw.join('\n').toLocaleLowerCase('it')});
    });
    Object.freeze(s.rows); filtered=s.rows;
    const live = {isBusy:()=>false,selectionChanged(){},cancelPendingSuggestions(){},controls:()=>'<span>Sola lettura</span>',inlineStatus:()=>''};
    sheet = createSheet({state:()=>s,rows:()=>filtered,save:()=>{},render,modal,backDialog:()=>closeDialog(true),refreshToolbar:updateCount,toast,esc,button,live,readOnly:true,
      searchQuery:()=>query,clearSearch:()=>{query='';search.value='';filtered=s.rows;}});
    render(); search.disabled=false; root.dataset.loaded=String(s.rows.length); root.dataset.columns=String(s.headers.length);
  }
  load().catch(error => { if (!abort.signal.aborted) { status.textContent=error.message; root.dataset.error='true'; } });
}
