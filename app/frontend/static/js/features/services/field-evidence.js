import {escapeHtml} from '../../format.js';
/** Number actual source identities once per card, independently of field order. */
export function sourceNumbers(references){return new Map([...new Set(references.map(ref=>String(ref.source_id)))].sort().map((source,index)=>[source,index+1]));}
const aliases={cost:'costs',classifications:'prestations'};
const fieldLabels={name:'Nome',description:'Descrizione',contacts:'Contatti',schedules:'Orari',prestations:'Prestazioni',conditions:'Accesso e destinatari',costs:'Costi',organizations:'Ente',categories:'Categoria'};
/** Own compact field references and one cancellable quotation popup for the exact selected card. */
export function createFieldEvidence({loader,scope,translate:t}){
 let generation=0,controller=null,dialog=null;
 function clear(){generation++;controller?.abort();controller=null;dialog?.remove();dialog=null;}
 scope.own(clear);
 const label=field=>t('map.evidence.fields.'+field,{},fieldLabels[field]||field);
 function unavailable(error){return t(error?.code==='catalogue_changed'?'map.evidence.stale':'map.evidence.unavailable',{},error?.code==='catalogue_changed'?'La versione è cambiata. Ricarica il contesto per consultare le fonti.':'Fonte non disponibile per questa versione o per i permessi attuali.');}
 function originalLink(value){try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}}
 /** Opening a reference reads one retained passage, never a full capture or a sibling's evidence. */
 function open(button,references,numbers,poi,language,current){
  const refs=[...references].sort((a,b)=>Number(b.availability==='available')-Number(a.availability==='available'));
  if(!current())return;dialog?.remove();const own=document.createElement('dialog');dialog=own;own.className='collection-dialog r2-evidence-dialog map-evidence-dialog';own.setAttribute('aria-labelledby','map-evidence-title');
  const number=numbers.get(String(refs[0].source_id));
  own.innerHTML=`<header><h2 id="map-evidence-title">${escapeHtml(refs[0].source_name||t('map.evidence.title',{},'Fonte'))} <bdi>[${number}]</bdi></h2><button type="button" data-evidence-close aria-label="${escapeHtml(t('common.close',{},'Chiudi'))}">×</button></header>
   ${refs.length>1?`<label>${escapeHtml(t('map.evidence.passage',{},'Passaggio della fonte'))}<select data-evidence-passage>${refs.map((ref,index)=>`<option value="${index}">${index+1}${ref.availability==='available'?'':' · '+escapeHtml(t('map.evidence.no_excerpt',{},'senza estratto'))}</option>`).join('')}</select></label>`:''}<article data-evidence-body role="status"></article>`;
  document.body.append(own);const body=own.querySelector('[data-evidence-body]');let passageGeneration=0,read=null;
  async function passage(index){
   const selected=refs[index],request=++passageGeneration;read?.abort();read=new AbortController();
   body.setAttribute('role','status');body.textContent=t('map.evidence.loading',{},'Caricamento della citazione…');
   try{
    const value=await loader.evidence(poi.id,language,selected.id,AbortSignal.any([controller.signal,read.signal]));
    if(!current()||dialog!==own||request!==passageGeneration||!own.open)return;
    const ref=value.reference;
    if(!ref||ref.id!==selected.id||String(ref.source_id)!==String(selected.source_id)||ref.field_key!==selected.field_key)throw Error('Evidence identity mismatch');
    const href=originalLink(ref.source_url);
    body.innerHTML=`
     ${ref.availability==='available'&&ref.quote?`<blockquote class="source-excerpt">${escapeHtml(ref.quote)}</blockquote>`:`<p role="alert">${escapeHtml(t('map.evidence.fragment_unavailable',{},'Il riferimento è conservato, ma il passaggio non è disponibile.'))}</p>`}
     ${href?`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('map.evidence.original',{},'Apri la fonte originale'))}</a>`:''}`;
   }catch(error){if(!current()||dialog!==own||request!==passageGeneration||read.signal.aborted)return;body.textContent=unavailable(error);body.setAttribute('role','alert');}
  }
  own.querySelector('[data-evidence-close]').onclick=()=>own.close();
  own.querySelector('[data-evidence-passage]')?.addEventListener('change',event=>void passage(Number(event.target.value)),{signal:controller.signal});
  own.addEventListener('close',()=>{passageGeneration++;read?.abort();own.remove();if(dialog===own)dialog=null;if(current()&&button.isConnected)button.focus();},{once:true});
  own.showModal();own.querySelector('[data-evidence-close]').focus();void passage(0);
 }
 /** Metadata is local to this detail; failures cannot clear the catalogue or retarget another card. */
 async function load(poi,root,language,isCurrent=()=>true){
  clear();if(!loader.evidence)return;
  const request=++generation;controller=new AbortController();const current=()=>request===generation&&!controller?.signal.aborted&&!scope.signal.aborted&&isCurrent();
  try{
   const value=await loader.evidence(poi.id,language,null,controller.signal);if(!current())return;
   const raw=poi.raw||poi;
   if(value.item_version_id!==(raw.item_version_id||raw.service_revision_id)||(value.binding_id||null)!==(raw.selected_binding_id||null))throw Error('Evidence target mismatch');
   const refs=value.references;if(!Array.isArray(refs)||refs.length>300||refs.some(ref=>!ref||!/^[0-9a-f]{64}$/.test(ref.id)||typeof ref.source_id!=='string'||!ref.source_id||typeof ref.field_key!=='string'||typeof ref.field!=='string'))throw Error('Invalid field references');
   const numbers=sourceNumbers(refs),groups=new Map(),hostKeys=new Map();
   for(const ref of refs){
    const field=aliases[ref.field]||ref.field;if(!fieldLabels[field])continue;
    const hosts=[...root.querySelectorAll('[data-map-field]')].filter(node=>node.dataset.mapField===field&&Number.isInteger(ref.occurrence)&&node.dataset.mapOccurrences?.split(',').includes(String(ref.occurrence)));
    let host=hosts[0]||root.querySelector(`[data-map-field-group="${field}"]`);
    if(!host&&field==='schedules')host=root.querySelector('#sec-orari .r2-hours-row');
    if(!host&&field==='name')host=root.querySelector('.service-title');
    if(!host&&field==='organizations')host=root.querySelector('.service-organizers');
    if(!host){const sources=root.querySelector('#sec-fonti');if(!sources)continue;host=document.createElement('p');host.dataset.mapFieldGroup=field;host.textContent=label(field);sources.append(host);}
    if(!hostKeys.has(host))hostKeys.set(host,hostKeys.size);
    const key=JSON.stringify([field,hostKeys.get(host),ref.source_id]);let group=groups.get(key);
    if(!group){group={host,refs:[]};groups.set(key,group);}group.refs.push(ref);
   }
   const sourceList=root.querySelector('[data-map-source-list]');
   if(sourceList){
    const sources=new Map();for(const ref of refs){if(!sources.has(ref.source_id))sources.set(ref.source_id,[]);sources.get(ref.source_id).push(ref);}
    sourceList.replaceChildren();
    for(const [id,number] of numbers){const passages=sources.get(id),button=document.createElement('button');button.type='button';button.className='source-badge';button.textContent=`${passages[0].source_name||id} [${number}]`;button.addEventListener('click',()=>open(button,passages,numbers,poi,language,current),{signal:controller.signal});sourceList.append(button);}
    const known=new Set(refs.map(ref=>ref.source_name));for(const source of raw.sources||[]){const name=source.source_name||source.name;if(name&&!known.has(name)){const badge=document.createElement('span');badge.className='source-badge';badge.textContent=name;sourceList.append(badge);known.add(name);}}
   }
   for(const group of groups.values()){
    const button=document.createElement('button');button.type='button';button.className='r2-evidence map-field-reference';button.textContent=`[${numbers.get(String(group.refs[0].source_id))}]`;
    button.setAttribute('aria-label',`${t('map.evidence.title',{},'Fonte')} ${button.textContent} · ${label(aliases[group.refs[0].field]||group.refs[0].field)}`);
    button.addEventListener('click',()=>open(button,group.refs,numbers,poi,language,current),{signal:controller.signal});if(group.host.classList.contains('r2-contact-row'))group.host.classList.add('has-field-reference');const sup=document.createElement('sup');sup.className='r2-reference';sup.append(button);group.host.append(' ',sup);
   }
  }catch(error){if(!current())return;const sources=root.querySelector('#sec-fonti');if(sources){const note=document.createElement('p');note.setAttribute('role','status');note.textContent=unavailable(error);sources.append(note);}}
 }
 return {load,clear};
}
