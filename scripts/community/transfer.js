// Local editor adapter. Only the operator's click opens a read-only preview.
function communityPreview(mode,rows){
 const form=document.createElement('form'),input=document.createElement('input');
 form.method='post';form.action='http://127.0.0.1:4420/community/anteprima';
 input.name='packet';input.type='hidden';input.value=JSON.stringify({mode,rows});
 form.append(input);document.body.append(form);form.submit();
}
async function recoveryInventory(){
 const port=location.port, docs=new Map(), deleted=new Set();
 const accepted=port==='4332'?/^egi-community-platform-(demo|workspace|preparations)-v1$/:
  port==='4331'?/^egi-community-(ai-connected-(organizations-)?v1|local-rules-v1)(-qa[-\w]*)?$/:
  /^(egi-moderation-(prototype|subsets)-v1$|egi\.catalogue\.local\.v1\.)/;
 function keep(key,value){
  let document=value;
  if(typeof value==='string')try{document=JSON.parse(value)}catch{ /* preserve unreadable originals */ }
  docs.set(key,{key,document});
 }
 for(const key of Object.keys(localStorage))if(accepted.test(key))keep(key,localStorage.getItem(key));
 if(port==='4331')await new Promise((resolve,reject)=>{
  const req=indexedDB.open('egi-community-preparations-v1');
  req.onupgradeneeded=()=>req.transaction.abort();
  req.onerror=()=>req.error.name==='AbortError'?resolve():reject(req.error);
  req.onsuccess=()=>{
   const db=req.result,tx=db.transaction('documents','readonly'),cursor=tx.objectStore('documents').openCursor();
   cursor.onsuccess=()=>{
    const item=cursor.result;if(!item)return;
    const key=String(item.key);
    if(key.startsWith('deleted:'))deleted.add(key.slice(8));
    if(accepted.test(key)){
     const prior=docs.get(key);
     keep(key,item.value);
     if(prior&&JSON.stringify(prior.document)!==JSON.stringify(docs.get(key).document))
      docs.set(key+'/legacy',{...prior,key:key+'/legacy'});
    }
    item.continue();
   };
   tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>{db.close();reject(tx.error)};
  };
 });
 return [...docs.values()].filter(({key})=>!deleted.has(key.split('/')[0].replace('organizations-v1','v1')));
}
if(location.search==='?recupero=1'){
 const show=async()=>{
  const panel=document.createElement('main');
  panel.style.cssText='max-width:760px;margin:6vh auto;padding:24px;display:block;overflow:auto;height:85vh';
  document.body.replaceChildren(panel);
  const title=document.createElement('h1'),msg=document.createElement('p');
  title.textContent='Salvataggi locali · '+location.port;
  msg.textContent='Controllo dei documenti di questo prototipo…';panel.append(title,msg);
  try{
   const rows=await recoveryInventory();
   msg.textContent=rows.length+' documenti trovati in questo browser. Gli originali rimarranno qui.';
   for(const row of rows){const line=document.createElement('p');line.textContent=row.key;panel.append(line)}
   const next=document.createElement('button');next.textContent='Verifica in Community';
   next.onclick=()=>communityPreview('storico',rows);panel.append(next);
  }catch{msg.textContent='Lettura incompleta. Nessun documento trasferito.'}
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show);else show();
}
