/** Address-only autocomplete: local first, revision guarded and explicitly enabled externally. */
export function createGeographySuggestions({context,providers,request,status}) {
 const input=document.getElementById('geo-query'),city=document.getElementById('geo-city'),country=document.getElementById('geo-country');
 const host=document.createElement('div'),menu=document.createElement('div'),message=document.createElement('p');
 menu.id='geo-address-suggestions';menu.setAttribute('role','listbox');menu.hidden=true;message.setAttribute('role','status');message.className='geo-suggestion-status';
 const label=document.createElement('label'),external=document.createElement('input');external.type='checkbox';label.append(external,document.createTextNode(' Abilita autocomplete esterno per questa domanda'));
 external.disabled=!providers.some(provider=>provider.configured&&provider.operations.includes('autocomplete'));external.dataset.unavailable=String(external.disabled);
 host.append(label,message,menu);input.closest('label').after(host);input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',menu.id);input.setAttribute('aria-expanded','false');
 let revision=0,timer=null,operation=null,rows=[],active=-1,chosen=null,composing=false;
 const inputId=crypto.randomUUID();
 function close(){rows=[];active=-1;menu.replaceChildren();menu.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');}
 function invalidate(){revision++;chosen=null;clearTimeout(timer);operation?.abort();operation=null;close();message.textContent='';}
 function choose(row){input.value=[row.address.street,row.address.civic].filter(Boolean).join(' ');city.value=row.address.city||'';country.value=row.address.country||'';chosen={address:row.address,selection:{input_id:inputId,revision,id:row.id}};close();message.textContent='Indirizzo selezionato da '+row.source+'. Nessuna posizione è stata spostata.';input.focus();}
 function render(){menu.replaceChildren();for(const [index,row] of rows.entries()){const button=document.createElement('button');button.type='button';button.id='geo-suggestion-'+index;button.setAttribute('role','option');button.setAttribute('aria-selected',String(index===active));button.textContent=row.label+' · '+row.source+(row.attribution?' · '+row.attribution:'');button.addEventListener('click',()=>choose(row));menu.append(button);}menu.hidden=!rows.length;input.setAttribute('aria-expanded',String(!!rows.length));}
 async function search(){
  if(composing||input.value.replace(/[^\p{L}\p{N}]/gu,'').length<3)return;
  const current=revision;operation=new AbortController();const signal=operation.signal;
  message.textContent=external.checked?'Ricerca locale; provider esterni selezionati solo se necessario.':'Suggerimenti dalle sole fonti locali.';
  const target=context();
  try{const response=await request('/autocomplete',{item_version_id:target.item_version_id,...(target.binding_version_id?{binding_version_id:target.binding_version_id,site_version_id:target.site_version_id}:{}),text:input.value,city:city.value,country:country.value,providers:providers.filter(plan=>plan.configured&&[...document.querySelectorAll('input[name=provider]:checked')].some(input=>input.value===plan.name)).map(plan=>plan.name),input_id:inputId,revision:current,external:external.checked},signal);
   if(signal.aborted||current!==revision||response.revision!==current)return;rows=response.suggestions;active=-1;render();message.textContent=rows.length?`${rows.length} indirizzi proposti. La selezione compila soltanto la domanda.`:({disabled:'Autocomplete non disponibile in questa composizione.',failed:'Errore nella fonte dei suggerimenti. Nessun fallback esterno automatico.',deferred:'Limite o capacità raggiunti. Nessun richiamo automatico.',cancelled:'Domanda superata.'})[response.outcome]||'Nessun suggerimento disponibile per questa domanda.';
  }catch(error){if(!signal.aborted&&current===revision)message.textContent=error.message||'Suggerimenti non disponibili.';}
 }
 function changed(){invalidate();if(!composing)timer=setTimeout(search,350);}
 for(const field of [input,city,country,external])field.addEventListener('input',changed);
 for(const checkbox of document.querySelectorAll('input[name=provider]'))checkbox.addEventListener('change',changed);
 input.addEventListener('compositionstart',()=>{composing=true;invalidate();});input.addEventListener('compositionend',()=>{composing=false;changed();});
 input.addEventListener('keydown',event=>{if(composing)return;if(event.key==='Escape'){invalidate();return;}if(menu.hidden)return;if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();active=(active+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length;render();input.setAttribute('aria-activedescendant','geo-suggestion-'+active);}else if(event.key==='Enter'&&active>=0){event.preventDefault();choose(rows[active]);}});
 return {invalidate,selection:()=>chosen};
}
