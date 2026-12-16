/** Local address combobox: source identities, explicit completion and one selected map point. */
const fold=value=>String(value).normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/’/g,"'").toLocaleLowerCase('it');
const key=value=>fold(value).trim().replace(/\s+/g,' ');
const address=row=>row.display_address||row.address;
const label=row=>row.display_label||row.label;

/** Complete only a literal suffix, never a fuzzy spelling correction or invented civic. */
export function literalCompletion(row, typed){
  if(!row||!typed)return null;
  const full=row.kind==='street_type'?label(row):address(row).street+(address(row).civic?' '+address(row).civic:'');
  for(const start of [0,...[...full.matchAll(/\s+/g)].map(match=>match.index+match[0].length)]){
    const tail=full.slice(start);
    if(fold(tail).startsWith(fold(typed))&&tail.length>typed.length&&tail.slice(typed.length).trim())return typed+tail.slice(typed.length);
  }
  return null;
}

/** Compare complete source/display addresses without treating fuzzy results as exact identities. */
export function exactSuggestion(row, typed){
  if(row.kind==='street_type')return false;
  const wanted=key(typed).replace(/,\s*roma$/,'');
  return [row.address,address(row)].some(value=>{
    const full=value.street+(value.civic?' '+value.civic:'');
    return [full,full.replace(/^\S+\s+/, '')].some(text=>key(text)===wanted);
  });
}

/** Own the menu, request cancellation and lifecycle; selection uses existing origin behavior. */
export function createAddressCatalogue({scope,http,translate:t,select,onSelectIntent}){
  const input=document.getElementById('addr-input'),status=document.getElementById('address-search-status');
  const menu=document.getElementById('address-results'),anchor=document.getElementById('address-input-anchor');
  const ghost=document.getElementById('address-completion'),prefix=ghost.querySelector('[data-prefix]'),suffix=ghost.querySelector('[data-suffix]');
  const sheet=document.getElementById('sheet-location');
  let selected=null,rows=[],active=-1,timer,frame,controller,revision=0,composing=false,completion=null,disposed=false,settleTimer,heldHeight=0;
  const fieldLabel=document.querySelector('label[for="addr-input"]');
  fieldLabel.dataset.i18n='map.catalogue.label';fieldLabel.textContent=t('map.catalogue.label');
  input.placeholder=t('map.catalogue.placeholder');input.dataset.i18nPlaceholder='map.catalogue.placeholder';
  input.dir='ltr';
  input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','both');
  input.setAttribute('aria-controls',menu.id);input.setAttribute('aria-expanded','false');
  menu.setAttribute('role','listbox');menu.classList.add('catalogue-options');menu.hidden=true;

  /** Hold the largest current panel for two quiet seconds; never keep stale choices active. */
  function holdSize(){
    heldHeight=Math.max(heldHeight,sheet.getBoundingClientRect?.().height||0);
    if(Number.isFinite(window.innerHeight))heldHeight=Math.min(heldHeight,window.innerHeight*.85,(window.visualViewport?.height||window.innerHeight)-16);
    if(heldHeight)sheet.style.minHeight=heldHeight+'px';
    clearTimeout(settleTimer);settleTimer=setTimeout(()=>{
      if(menu.inert)close();else{sheet.style.removeProperty('min-height');heldHeight=0;}
    },2000);
  }

  /** Clear presentation immediately for dismissal, or reserve it while results are replaced. */
  function close(keepSize=false){
    cancelAnimationFrame(frame);frame=null;completion=null;suffix.textContent='';active=-1;
    if(keepSize){holdSize();menu.inert=true;menu.setAttribute('aria-busy','true');}
    else{clearTimeout(settleTimer);heldHeight=0;sheet.style.removeProperty('min-height');menu.hidden=true;menu.inert=false;menu.removeAttribute('aria-busy');}
    input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');
  }

  /** Invalidate pending search/resolution before a new user action. */
  function begin(keepSize=false){
    status.classList.remove('visually-hidden');clearTimeout(timer);controller?.abort();controller=new AbortController();revision++;close(keepSize);return {signal:controller.signal,revision};
  }

  /** Results stay in the sheet flow, reserving space above the reference actions. */
  function place(){
    if(menu.hidden)return;
    if(!sheet.classList.contains('shown')){close();return;}
    frame=requestAnimationFrame(place);
  }

  /** Draw the server-owned readable suffix without changing the editable input. */
  function inline(){
    completion=null;prefix.textContent=input.value;suffix.textContent='';
    if(menu.hidden||menu.inert||composing||document.activeElement!==input||input.selectionStart!==input.value.length||input.selectionEnd!==input.value.length)return;
    const row=rows[Math.max(0,active)],value=literalCompletion(row,input.value);
    if(!value)return;
    completion={row,value};suffix.textContent=value.slice(input.value.length);
    const style=getComputedStyle(input);
    Object.assign(ghost.style,{font:style.font,letterSpacing:style.letterSpacing,padding:style.padding,
      borderWidth:style.borderWidth,borderStyle:'solid',borderColor:'transparent'});
    ghost.scrollLeft=input.scrollLeft;
  }

  /** Keep focus in the combobox while announcing and highlighting a keyboard option. */
  function highlight(index){
    active=index;
    [...menu.children].forEach((option,i)=>option.setAttribute('aria-selected',String(index===i)));
    const option=menu.children[index];
    if(option){input.setAttribute('aria-activedescendant',option.id);option.scrollIntoView({block:'nearest'});}
    inline();
  }

  /** Resolve one explicit identity; failures never replace the previous map reference. */
  async function resolve(row,civic=address(row)?.civic??null){
    onSelectIntent();
    const current=begin();status.textContent=t('map.catalogue.searching');
    try{
      const response=await http.request('/api/address-catalog/v1/map-point',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({street_id:row.street_id,snapshot_id:row.snapshot_id,civic,
          input_revision:String(current.revision),allow_approximate_coordinates:civic===null}),signal:current.signal});
      if(current.signal.aborted||scope.signal.aborted||current.revision!==revision)return;
      if(response.status===409){selected=null;status.classList.remove('visually-hidden');status.textContent=t('map.catalogue.stale');return;}
      if(!response.ok)throw Error('catalogue_unavailable');
      const result=await response.json();
      if(current.signal.aborted||scope.signal.aborted||current.revision!==revision)return;
      if(!result.map_point){status.textContent=t('map.catalogue.no_point');return;}
      const kind=t(result.point_kind==='street_representative'?'map.catalogue.indicative':'map.catalogue.source');
      select(result.map_point.latitude,result.map_point.longitude,label(result)+' · '+kind);
      status.textContent=kind;
    }catch{if(!current.signal.aborted&&!scope.signal.aborted){status.classList.remove('visually-hidden');status.textContent=t('map.catalogue.unavailable');}}
  }

  /** Selecting a street refines civic input; only an explicit civic choice selects a point. */
  function choose(row){
    if(row.kind==='street_type'){selected=null;input.value=label(row)+' ';void search(input.value,false);}
    else if(row.kind==='street'){
      begin();selected={row,prefix:address(row).street};input.value=selected.prefix+' ';input.focus();status.textContent='';
    }else void resolve(row);
  }

  /** Show a current result set, keeping the input value and its source IDs separate. */
  function render(){
    menu.replaceChildren();active=-1;menu.inert=false;menu.removeAttribute('aria-busy');
    rows.forEach((row,index)=>{
      const option=document.createElement('button');option.type='button';option.className='catalogue-option';
      option.id='address-option-'+index;option.setAttribute('role','option');option.setAttribute('aria-selected','false');option.tabIndex=-1;
      const text=document.createElement('span'),meta=document.createElement('small');text.textContent=label(row);
      meta.textContent=t('map.catalogue.'+(row.kind==='street_type'?'type':row.kind==='street'?'street':row.membership==='free'?'free':'civic'));
      option.append(text,meta);option.addEventListener('mousedown',event=>event.preventDefault(),{signal:scope.signal});
      option.addEventListener('click',()=>choose(row),{signal:scope.signal});menu.append(option);
    });
    menu.hidden=!rows.length||document.activeElement!==input;
    input.setAttribute('aria-expanded',String(!menu.hidden));
    status.classList.toggle('visually-hidden',rows.length>0);status.textContent=t(rows.length?'map.catalogue.results':'map.catalogue.no_match',{count:rows.length});
    inline();if(!menu.hidden)place();holdSize();
  }

  /** Search or explicitly submit; obsolete replies cannot move the map or repopulate the menu. */
  async function search(value,submit=true){
    if(submit)onSelectIntent();
    const current=begin(!submit),query=value.trim();
    if(selected){
      const rest=fold(query).startsWith(fold(selected.prefix))?query.slice(selected.prefix.length):null;
      if(rest===null||(rest&&!/^\s+\d/.test(rest)))selected=null;
      else if(submit)return resolve(selected.row,rest.trim()||null);
      else if(!rest){status.textContent='';return;}
    }
    if(!selected&&query.length<3){status.textContent=t('map.catalogue.short');return;}
    const body={query:selected?query.slice(selected.prefix.length).trim():query,input_revision:String(current.revision)};
    if(selected)Object.assign(body,{street_id:selected.row.street_id,snapshot_id:selected.row.snapshot_id});
    status.textContent=t('map.catalogue.searching');if(heldHeight)status.classList.add('visually-hidden');
    try{
      const response=await http.request('/api/address-catalog/v1/suggest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:current.signal});
      if(current.signal.aborted||scope.signal.aborted||current.revision!==revision)return;
      if(response.status===409){selected=null;status.classList.remove('visually-hidden');status.textContent=t('map.catalogue.stale');return;}
      if(!response.ok)throw Error('catalogue_unavailable');
      const data=await response.json();
      if(current.signal.aborted||scope.signal.aborted||current.revision!==revision||data.input_revision!==body.input_revision)return;
      const candidates=data.suggestions;rows=candidates.slice(0,5);
      if(submit){const exact=candidates.filter(row=>exactSuggestion(row,query));if(exact.length===1)return resolve(exact[0]);input.focus({preventScroll:true});}
      render();
    }catch{if(!current.signal.aborted&&!scope.signal.aborted){status.classList.remove('visually-hidden');status.textContent=t('map.catalogue.unavailable');}}
  }

  input.addEventListener('input',()=>{begin(true);status.textContent='';if(!composing)timer=setTimeout(()=>void search(input.value,false),220);},{signal:scope.signal});
  input.addEventListener('keydown',event=>{
    if(composing||event.isComposing)return;
    if(event.key==='Escape'){const visible=!menu.hidden;begin();if(visible){event.preventDefault();event.stopPropagation();}return;}
    if(['Tab','ArrowRight'].includes(event.key)&&completion&&!menu.inert&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey){
      event.preventDefault();const accepted=completion;begin();input.value=accepted.value;
      if(accepted.row.kind==='street')selected={row:accepted.row,prefix:accepted.value};
      else void search(input.value,false);
      input.setSelectionRange(input.value.length,input.value.length);return;
    }
    if(['ArrowDown','ArrowUp'].includes(event.key)&&!menu.hidden&&!menu.inert){event.preventDefault();highlight(active<0?(event.key==='ArrowDown'?0:rows.length-1):(active+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length);return;}
    if(event.key==='Enter'&&!menu.hidden&&!menu.inert&&active>=0){event.preventDefault();choose(rows[active]);}
  },{signal:scope.signal});
  input.addEventListener('compositionstart',()=>{composing=true;begin();},{signal:scope.signal});
  input.addEventListener('compositionend',()=>{composing=false;void search(input.value,false);},{signal:scope.signal});
  // A pointer click must reach its button before collapsing the sheet's result space.
  input.addEventListener('blur',event=>{if(!event.relatedTarget?.closest('button'))close();},{signal:scope.signal});
  for(const event of ['keyup','click','scroll'])input.addEventListener(event,inline,{signal:scope.signal});
  document.addEventListener('click',event=>{if(!anchor.contains(event.target)&&!menu.contains(event.target))close();},{signal:scope.signal});
  function dispose(){
    if(disposed)return;disposed=true;controller?.abort();clearTimeout(timer);close();
    menu.replaceChildren();
  }
  window.addEventListener('resize',()=>{if(heldHeight)holdSize();},{signal:scope.signal});
  window.visualViewport?.addEventListener('resize',()=>{if(heldHeight)holdSize();},{signal:scope.signal});
  scope.signal.addEventListener('abort',dispose,{once:true});
  return {search,cancel:begin,dispose};
}
