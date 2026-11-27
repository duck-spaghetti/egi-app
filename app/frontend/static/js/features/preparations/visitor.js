/** Stage an optional private attachment before submitting the ordinary contribution form. */
const panel=document.getElementById('visitor-evidence');
if(panel) {
  panel.hidden=false;
  const form=panel.closest('form'), file=document.getElementById('visitor-file');
  const status=document.getElementById('visitor-status');
  let stageKey=crypto.randomUUID(), receipt, sealed=false, pending=false;
  function hidden(name,value) {
    let input=form.elements.namedItem(name);
    if(!input){input=document.createElement('input');input.type='hidden';input.name=name;form.append(input);}
    input.value=value;
  }
  form.addEventListener('input',()=>{
    receipt=null;stageKey=crypto.randomUUID();sealed=false;
    for(const name of ['draft_id','draft_evidence','draft_submit_key','draft_version'])form.elements.namedItem(name)?.remove();
  });
  async function stage() {
    const selected=file.files[0];
    if(selected?.size>5242880)throw new Error('Il file supera 5 MiB.');
    const attachment=selected?await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;
      reader.readAsDataURL(selected);
    }):null;
    const body={request_key:stageKey,text:[form.elements.name?.value,form.elements.offer?.value,form.elements.message?.value,form.elements.value?.value].filter(Boolean).join('\n'),
      public_attestation:false,trap:form.elements.website.value,attachment,media_type:attachment?(selected.type||'application/octet-stream'):null};
    const response=await fetch('/contribuisci/bozze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const value=await response.json();
    if(!response.ok || value.status!=='staged')throw new Error('Impossibile registrare la bozza.');
    return value;
  }
  form.addEventListener('submit', async event=>{
    if(sealed || !file.files.length)return;
    event.preventDefault();
    if(pending)return;
    pending=true;
    try {
      const key=stageKey; const staged=receipt || await stage();
      if(key!==stageKey)return;
      receipt=staged;hidden('draft_id',receipt.draft_id);hidden('draft_version',receipt.version);
      hidden('draft_evidence',receipt.evidence_id || '');hidden('draft_submit_key',crypto.randomUUID());
      sealed=true;form.requestSubmit();
    }catch(error){status.textContent=error.message;}finally{pending=false;}
  });
}
