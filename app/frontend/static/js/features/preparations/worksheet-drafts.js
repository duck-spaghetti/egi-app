/** Request field-scoped proposals and show explicit decisions against their source and context. */
export function attachDrafts(root) {
  const panel = document.getElementById('worksheet-drafts');
  const status = document.getElementById('draft-status') || document.getElementById('edition-status');
  const base = '/moderazione/contribuisci/api/preparazioni/' + root.dataset.workspace + '/bozze';
  let current, observed, lastAttempt;
  const polling = new Map();
  function completed(job) {
    status.textContent = job.proposals.length+' proposte · '+job.abstained+' senza proposta · '+job.diagnostics.length+' errori';
  }
  function collect(body) {
    if (polling.has(body.request_key)) return polling.get(body.request_key);
    const edition = current.receipt.edition_id;
    const task = (async () => {
      for (let attempt=0; attempt<90 && current.receipt.edition_id===edition; attempt++) {
        const job = await current.request(base+'/risultato',body,false);
        if (current.receipt.edition_id!==edition) return;
        if (job.status==='completed') { completed(job); await current.loadPage(); return; }
        if (job.status==='failed') throw new Error('Analisi non riuscita. Puoi richiedere una nuova bozza.');
        status.textContent='Richiesta registrata. In attesa del worker…';
        await new Promise(resolve => setTimeout(resolve,650));
      }
      if (current.receipt.edition_id===edition) status.textContent='Richiesta in attesa. Riapri il foglio per continuare.';
    })().finally(() => polling.delete(body.request_key));
    polling.set(body.request_key,task);
    return task;
  }
  async function resume(id) {
    const jobs = await current.request(base+'?edition='+id);
    if (current.receipt.edition_id!==id) return;
    await Promise.all(jobs.jobs.map(job => collect({request_key:job.request_key,targets:job.targets})));
  }
  root.addEventListener('worksheet-page',event => {
    current = event.detail;
    if (panel && observed !== current.receipt.edition_id) {
      observed = current.receipt.edition_id;
      resume(observed).catch(error => { status.textContent=error.message; });
    }
    for (const row of current.page.rows) {
      const card = document.querySelector('[data-row="'+row.row_id+'"]');
      if (!card) continue;
      for (const proposal of row.proposals || []) {
        const line = document.createElement('p');
        line.textContent = proposal.field+' · '+JSON.stringify(proposal.value)+' · '+({
          pending:'Da valutare',stale:'Il campo o il contesto è cambiato',applied:'Applicata',conflict:'Conflitto con una correzione'
        }[proposal.status] || proposal.status)+' ';
        const read = document.createElement('button'); read.type='button'; read.textContent='Leggi passaggio';
        read.onclick=async () => {
          try {
            const fact=await current.request('/moderazione/contribuisci/api/fatti/'+proposal.locator_id);
            status.textContent='Fonte · record '+fact.record_no+' · '+JSON.stringify(fact.selector)+' · '+fact.original_json;
          } catch (error) { status.textContent=error.message; }
        };
        if (proposal.citation?.quote) {
          const quote = document.createElement('q');
          quote.textContent=proposal.citation.quote;
          line.append(quote);
        }
        line.append(read);
        if (panel && proposal.status === 'pending') {
          const accept=document.createElement('button'); accept.type='button'; accept.textContent='Accetta proposta';
          accept.onclick=async () => {
            accept.disabled=true;
            try { await current.request(base+'/'+proposal.proposal_id+'/accetta',{}); await current.loadPage(); }
            catch(error) { status.textContent=error.message; accept.disabled=false; }
          };
          line.append(accept);
        }
        card.append(line);
      }
    }
  });
  if (!panel) return;
  const labels=JSON.parse(document.getElementById('worksheet-labels').textContent);
  const fieldList=document.getElementById('draft-fields');
  for (const field of JSON.parse(document.getElementById('worksheet-fields').textContent)) {
    const input=document.createElement('input'), label=document.createElement('label');
    input.type='checkbox'; input.value=field;
    label.append(input,document.createTextNode(' '+labels[field])); fieldList.append(label);
  }
  const generate=document.getElementById('draft-generate');
  generate.onclick=async () => {
    const fields=[...fieldList.querySelectorAll('input:checked')].map(input => input.value);
    const targets=(current?.page.rows || []).filter(r => r.selected).flatMap(row =>
      fields.map(field=>({row_id:row.row_id,head:row.head,field})));
    if (!targets.length || !document.getElementById('draft-public').checked) {
      status.textContent='Seleziona righe, campi e conferma che i passaggi sono pubblici.'; return;
    }
    generate.disabled=true;
    try {
      const signature=JSON.stringify(targets);
      if (!lastAttempt || lastAttempt.signature!==signature) lastAttempt={signature,key:crypto.randomUUID()};
      const body={targets,request_key:lastAttempt.key};
      const result=await current.request(base,{...body,public_attestation:true},false);
      lastAttempt=null;
      if (result.status==='completed') { completed(result); await current.loadPage(); }
      else await collect(body);
    } catch(error) { status.textContent=error.message; }
    finally { generate.disabled=false; }
  };
}
