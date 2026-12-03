/** Stage one private file or opt-in development draft from the ordinary visitor form. */
const panel = document.getElementById('visitor-evidence');
if (panel) {
  panel.hidden = false;
  const form = panel.closest('form'), file = document.getElementById('visitor-file');
  const status = document.getElementById('visitor-status'), source = document.getElementById('visitor-source');
  const attested = document.getElementById('visitor-attested'), generate = document.getElementById('visitor-generate');
  const reference = document.getElementById('visitor-source-ref');
  const candidates = document.getElementById('visitor-candidates');
  let stageKey = crypto.randomUUID(), analysisKey = crypto.randomUUID(), submitKey = crypto.randomUUID();
  let receipt, sealed = false, pending = false;
  const chosen = new Map();

  function hidden(name, value) {
    let input = form.elements.namedItem(name);
    if (!input) { input = document.createElement('input'); input.type = 'hidden'; input.name = name; form.append(input); }
    input.value = value;
  }
  function resetStage() {
    receipt = null; sealed = false; stageKey = crypto.randomUUID(); analysisKey = crypto.randomUUID();
    candidates?.replaceChildren(); chosen.clear(); status.textContent = '';
  }
  for (const input of [file, source, reference, attested]) input?.addEventListener('input', resetStage);
  form.addEventListener('input', event => {
    sealed = false; submitKey = crypto.randomUUID(); chosen.delete(event.target.name);
    for (const name of ['draft_id','draft_evidence','draft_submit_key','draft_version','draft_fields']) form.elements.namedItem(name)?.remove();
  });
  async function post(path, body) {
    const response = await fetch('/contribuisci/bozze' + path, {method:'POST',
      headers:{'Content-Type':'application/json'},body:body ? JSON.stringify(body) : undefined});
    if (!response.ok) throw new Error('La bozza non è disponibile. Riprova.');
    return response.json();
  }
  async function stage() {
    if (receipt) return receipt;
    const key = stageKey, selected = file.files[0];
    if (selected?.size > 5242880) throw new Error('Il file supera 5 MiB.');
    const attachment = selected ? await new Promise((resolve,reject) => {
      const reader = new window.FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject;
      reader.readAsDataURL(selected);
    }) : null;
    const result = await post('', {request_key:key,text:source?.value || '',
      source:reference.value.trim() || null,public_attestation:Boolean(attested?.checked),trap:form.elements.website.value,attachment,
      media_type:selected ? selected.type || 'application/octet-stream' : null});
    if (key !== stageKey) throw new Error('La fonte è cambiata. Riprova.');
    if (result.status === 'trapped') return result;
    if (result.status !== 'staged') throw new Error('Ricezione temporaneamente sospesa. Riprova più tardi.');
    receipt = result; return receipt;
  }
  function targetFor(field) {
    if (form.elements.category) return field === form.elements.category.value ? form.elements.namedItem('value') : null;
    return form.elements.namedItem(field);
  }
  function show(items) {
    candidates.replaceChildren();
    for (const item of items) {
      const target = targetFor(item.field);
      if (!target || target.maxLength > 0 && item.value.length > target.maxLength) continue;
      const line = document.createElement('p'), choose = document.createElement('button');
      choose.type = 'button'; choose.textContent = 'Usa per ' + (target.labels?.[0]?.textContent.trim() || item.field);
      choose.addEventListener('click', () => {
        target.value = item.value; target.dispatchEvent(new Event('input',{bubbles:true}));
        chosen.set(item.field,item.value); choose.disabled = true;
      });
      line.append(document.createTextNode(item.quote + ' '), choose); candidates.append(line);
    }
    status.textContent = candidates.children.length ? 'Scegli i valori da inserire nel modulo.' : 'Nessuna proposta con una citazione utilizzabile.';
  }
  generate?.addEventListener('click', async () => {
    if (!attested.checked || !source.value.trim()) { status.textContent='Inserisci il testo della fonte e conferma che è pubblico.'; return; }
    generate.disabled = true;
    try {
      const draft = await stage(), key = stageKey;
      const analysis = await post('/' + draft.draft_id + '/analisi',{version:draft.version,request_key:analysisKey});
      if (analysis.status === 'ineligible') throw new Error('Il testo non contiene passaggi utilizzabili.');
      status.textContent = 'Elaborazione della bozza in corso…';
      for (let attempt = 0; attempt < 60 && stageKey === key; attempt++) {
        const job = await post('/' + draft.draft_id + '/risultato');
        if (stageKey !== key) return;
        if (job.status === 'completed') { show(job.result.candidates); return; }
        if (job.status === 'failed') throw new Error('Elaborazione non riuscita. Puoi compilare il modulo.');
        await new Promise(resolve => setTimeout(resolve,500));
      }
      if (stageKey === key) status.textContent = 'Bozza in attesa. Premi di nuovo per leggere il risultato.';
    } catch (error) { status.textContent = error.message; }
    finally { generate.disabled = false; }
  });
  form.addEventListener('submit', async event => {
    if (sealed || (!file.files.length && !receipt)) return;
    event.preventDefault();
    if (pending) return;
    pending = true;
    try {
      const draft = await stage();
      if (draft.status === 'staged') {
        hidden('draft_id',draft.draft_id); hidden('draft_version',draft.version);
        hidden('draft_evidence',draft.evidence_id || ''); hidden('draft_submit_key', submitKey);
        hidden('draft_fields',JSON.stringify([...chosen].filter(([field,value]) => targetFor(field)?.value === value).map(([field]) => field)));
      }
      if (form.reportValidity()) { sealed = true; window.HTMLFormElement.prototype.submit.call(form); }
    } catch (error) { status.textContent = error.message; }
    finally { pending = false; }
  });
}
