import {createGeographySuggestions} from './geography-suggestions.js';
/** Item-owned geographical comparison: selection, research and decision stay distinct. */
const boot = JSON.parse(document.getElementById('geo-bootstrap').textContent);
const $ = id => document.getElementById(id);
let snapshot=boot.snapshot, history=boot.history, opened=null, selected=null, impact=null, busy=false, retry=null, draftDirty=false;
let siteSelector=null,siteFacts=null;
const token=document.querySelector('meta[name=egi-local-token]').content;
const query=new URLSearchParams(location.search), forwarded=new URLSearchParams();
if(query.has('catalogue'))forwarded.set('catalogue',query.get('catalogue'));
if(snapshot.selected_binding_id)forwarded.set('binding',snapshot.selected_binding_id);
const follow=forwarded.size?'?'+forwarded:'';
const status=(text,error=false)=>{ $('geo-status').textContent=text; $('geo-status').dataset.error=String(error); };
const text=(tag,value,className='')=>{const el=document.createElement(tag);el.textContent=value;el.className=className;return el;};
const pair=point=>point&&Number.isFinite(point.latitude)&&Number.isFinite(point.longitude);
const approximate=precision=>['civic_estimate','street','square'].includes(precision);
const banner=precision=>precision==='civic_estimate'?'approssimazione al civico':'app. sulla via';
const purposes={comparison:'Confronto',doubt:'Dubbio dichiarato',missing:'Posizione mancante',address_changed:'Indirizzo cambiato',legacy:'Ricerca precedente'};
const actions={adopt:'Punto adottato',manual:'Punto manuale',keep:'Punto mantenuto',defer:'Riesame rimandato',no_match:'Nessuna corrispondenza'};
const precisions={entrance:'Ingresso',civic:'Civico',civic_estimate:'Approssimazione al civico',street:'Sulla via',square:'Piazza / piazzetta',centroid:'Centroide',unknown:'Precisione non indicata'};
const outcomes={succeeded:'Prove disponibili',no_match:'Nessuna corrispondenza',failed:'Errore tecnico',interrupted:'Interrotta',not_executed:'Non interrogato',deferred:'In attesa dei limiti'};
const providerLabel=name=>({civic_registry:'Registro civico',anncsu:'ANNCSU'})[name]||name;
const names={missing:'Posizione mancante',to_verify:'Da verificare',discordant:'Discordante',accepted_exact:'Punto adottato',accepted_approximate:'Punto approssimato adottato'};
const map=window.L?L.map('geo-map',{scrollWheelZoom:false}).setView([41.9,12.5],11):null;
const markers=map?L.layerGroup().addTo(map):null;
const candidateMarkers=new Map();
if(map){
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
 map.on('click',event=>{if(busy||!snapshot.editing?.available||!$('geo-manual-map').checked||snapshot.details.selection_required)return;$('geo-latitude').value=event.latlng.lat.toFixed(7);$('geo-longitude').value=event.latlng.lng.toFixed(7);$('geo-action').value='manual';draftDirty=true;controls();status('Punto manuale preparato. Documenta precisione, metodo e motivo prima di confermare.');});
}
function heads(){if(snapshot.selected_binding_id)return snapshot.expected_heads;const c=snapshot.context;return c.target_kind==='derived'?{item_version_id:c.item_version_id}:{service_work:c.canonical_work_revision_id,service_public:c.canonical_public_revision_id,location_work:c.location_work_revision_id,location_public:c.location_public_revision_id};}
function context(){return {item_version_id:snapshot.context.item_version_id,...(snapshot.selected_binding_id?{binding_version_id:snapshot.context.binding_version_id,site_version_id:snapshot.context.site_version_id}:{}),mode:$('geo-mode').value,purpose:$('geo-purpose').value,expected_heads:heads()};}
async function api(path,body,signal){
 const suffix=path.includes('?')?follow.replace('?','&'):follow;
 const response=await fetch(boot.api+path+suffix,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,headers:body?{'Content-Type':'application/json','X-EGI-Local-Token':token}:{},body:body?JSON.stringify(body):undefined});
 if(!response.ok){const error=new Error(({401:'La sessione non è più valida. Riapri la preparazione.',403:'Questa operazione non è autorizzata.',409:'Revisioni o impatti cambiati: riapri le prove e conferma di nuovo.',422:'La scelta è incompleta o incompatibile con le prove.',429:'Limite raggiunto: consulta i limiti prima di una nuova chiamata.',503:'Operazione non disponibile. Le prove già registrate restano conservate.'})[response.status]||'Operazione non riuscita.');error.status=response.status;throw error;}
 return response.json();
}
const retryButton=text('button','Ripeti la precedente operazione con la stessa ricevuta','button');retryButton.type='button';retryButton.hidden=true;$('geo-status').after(retryButton);
async function run(operation){if(busy)return;busy=true;retryButton.hidden=true;controls();try{await operation();}catch(error){status(error.message||'Operazione interrotta.',true);retryButton.hidden=!retry||[401,403,409,422].includes(error.status);}finally{busy=false;controls();}}
async function mutate(path,body,complete){
 const attempt=async()=>{const result=await api(path,body);retry=null;await complete(result);};retry=attempt;await attempt();
}
retryButton.addEventListener('click',()=>run(()=>retry?.()));
function controls(){
 const readOnly=!snapshot.editing?.available,blocked=busy||readOnly||snapshot.details.selection_required;
 for(const field of document.querySelectorAll('#geo-search input,#geo-search select,#geo-search button,#geo-decision input,#geo-decision select,#geo-decision textarea,#geo-decision button'))field.disabled=blocked||field.dataset.unavailable==='true'||(field.id==='geo-verification-address'&&snapshot.context.target_kind==='derived');
 for(const field of document.querySelectorAll('#geo-candidates input'))field.disabled=blocked||!!opened?.decision||field.dataset.unavailable==='true';
 $('geo-manual-map').disabled=blocked;$('geo-save').disabled=blocked||!opened||!!opened.decision||!impact;$('geo-reconfirm').disabled=blocked||!opened;
 $('geo-save').textContent=snapshot.context.target_kind==='derived'?'Conferma la decisione privata':$('geo-scope').value==='shared'&&impact?`Conferma per tutti i ${impact.services_total??impact.total} servizi`:'Conferma solo per questo servizio';
 let warning=$('geo-readonly-warning');if(!warning){warning=text('p','','geo-warning');warning.id='geo-readonly-warning';$('geo-status').after(warning);}warning.textContent=snapshot.editing?.reason==='physical_site_required'?'Questo legame descrive un’area. Associa una sede fisica nella preparazione prima di scegliere un punto.':'Questa scheda è consultabile in sola lettura. Ricerca e decisioni non sono disponibili.';warning.hidden=!readOnly;renderChoicePreview();renderSiteChoice();
}
function addMarker(point,label,color,options={}){if(!map||!pair(point))return null;return L.circleMarker([point.latitude,point.longitude],{radius:8,color,fillColor:color,fillOpacity:.65,...options}).bindTooltip(text('span',label)).addTo(markers);}
function renderChoicePreview(){
 const target=$('geo-choice-preview');target.replaceChildren();const action=$('geo-action').value;
 const changesPoint=['adopt','manual'].includes(action),detachment=$('geo-detachment-note');
 if(detachment)detachment.hidden=!changesPoint||!impact?.requires_detachment||!!opened?.decision;
 target.append(text('strong','Anteprima della decisione'));
 if(!opened){target.append(text('p','Apri una ricerca e le prove prima di decidere.'));return;}
 if(opened.decision){target.append(text('p','Decisione già registrata: '+(actions[opened.decision.action]||'consulta la ricevuta')+'.'),text('small','Non è una nuova anteprima. Per una nuova scelta riapri le prove alle revisioni attuali.'));return;}
 const previous=snapshot.geography,chosen=action==='adopt'?selected?.candidate:action==='manual'?{latitude:$('geo-latitude').value?Number($('geo-latitude').value):null,longitude:$('geo-longitude').value?Number($('geo-longitude').value):null,precision:$('geo-precision').value}:action==='keep'?{...previous,precision:$('geo-precision').value||previous.precision}:previous;
 const describe=point=>pair(point)?`${point.latitude}, ${point.longitude} · ${precisions[point.precision]||'Precisione non indicata'}`:'Senza punto';
 target.append(text('p','Prima: '+describe(previous)),text('p',['defer','no_match'].includes(action)?'Dopo: punto precedente conservato; riesame ancora aperto.':chosen?'Dopo: '+describe(chosen):'Dopo: seleziona un candidato.'));
 if(approximate(chosen?.precision))target.append(text('p',banner(chosen.precision),'geo-banner'));
 target.append(text('p','Indirizzo della scheda conservato: '+(snapshot.details.address||'non indicato')));
 const affected=impact?.services_total??impact?.total??'…';
 target.append(text('p',snapshot.context.target_kind==='derived'?'Ambito: sola versione privata; genitore e canonico invariati.':!changesPoint?($('geo-scope').value==='shared'?`Decisione per i ${affected} servizi indicati, conservando punti e legami.`:'Decisione per questa sede, conservando punto e legame.'):$('geo-scope').value==='shared'?`Ambito: tutti i ${affected} servizi dell’anteprima.`:'Ambito: solo questa sede del servizio; eventuale separazione della sede condivisa.'));
 target.append(text('p',$('geo-verify').checked?(snapshot.context.target_kind==='derived'?'Verifica: sola intenzione privata documentata.':'Verifica editoriale richiesta esplicitamente; il server ricontrolla prova e indirizzo.'):'Nessuna nuova verifica editoriale richiesta.'));
 target.append(text('small','La revisione pubblica resta invariata. Soltanto il pulsante di conferma registra la decisione.'));
}
function highlightCandidate(){
 for(const [input,marker] of candidateMarkers){const active=input.checked;marker?.setStyle({radius:active?12:8,weight:active?4:2,color:active?'#286149':'#ac7626'});input.closest('label').classList.toggle('geo-selected',active);if(active)marker?.bringToFront();}
 controls();
}
function pointCard(title,point,details=''){
 const card=text('div','','geo-point');card.append(text('strong',title),text('small',details));
 card.append(text('p',pair(point)?`${point.latitude}, ${point.longitude}`:'Senza punto'));
 if(approximate(point?.precision))card.append(text('p',point.banner||banner(point.precision),'geo-banner'));
 return card;
}
function renderPoints(){
 markers?.clearLayers();const target=$('geo-points');target.replaceChildren();const g=snapshot.geography;
 if(snapshot.site_context&&snapshot.details.selection_required)target.append(text('p','Scegli una sede per consultarne punto, precisione e prove.'));
 else{target.append(pointCard('Punto di lavoro',g,(names[g.state]||g.state)+(g.declared_doubt_pending?' · dubbio dichiarato: nuova ammissibilità sospesa':'')));addMarker(g,'Punto di lavoro','#286149');}
 if(!snapshot.details.public_points.length)target.append(pointCard(snapshot.context.canonical_public_revision_id?'Servizio pubblicato senza punto':'Servizio non pubblicato',null));
 for(const point of snapshot.details.public_points){
  const title=point.site_relation==='selected_site'?'Pubblicato della sede selezionata':point.site_relation?'Pubblicato del servizio · '+point.site_label:'Pubblicato';
  const detail=point.site_relation==='other_or_previous_site'?'Altra sede o sede precedente del servizio: questo non è il punto di lavoro della sede selezionata.':point.site_relation==='unselected'?'Pubblicazione del servizio; scegli una sede per il confronto.':'Versione pubblica; una ricerca non la sostituisce';
  target.append(pointCard(title,point,detail));addMarker(point,title,'#3d65a5');
 }
 for(const point of snapshot.details.source_places||[]){target.append(pointCard(point.name||'Sede sorgente',point,'Prova sorgente · '+(point.address||'indirizzo non indicato')));addMarker(point,'Prova sorgente','#6e7770');}
 $('geo-selection-warning').hidden=!snapshot.details.selection_required;
 if(snapshot.site_context)$('geo-selection-warning').textContent=snapshot.site_context.sites.length?'Scegli esplicitamente una sede per cercare, confrontare e decidere. Le prove sorgente restano separate.':'Nessuna sede editoriale associata. Le prove sorgente restano consultabili; crea il legame dalla preparazione.';
 $('geo-scope-label').hidden=snapshot.context.target_kind==='derived';
 $('geo-address').textContent=snapshot.details.address||'Indirizzo non indicato nella fonte';
 $('geo-useful').checked=!!g.useful;$('geo-directions').value=g.directions||'';
 const addresses=$('geo-verification-address');addresses.replaceChildren(text('option','Scegli un indirizzo tipizzato'));addresses.firstChild.value='';
 for(const address of snapshot.details.addresses){const option=text('option',address.formatted||address.line1);option.value=address.address_id;addresses.append(option);}
 $('geo-verification-address').disabled=snapshot.context.target_kind==='derived';
 if(snapshot.geography.declared_doubt_pending)status('Dubbio dichiarato: la nuova ammissibilità è sospesa. Il punto e il pubblicato restano conservati.');
 if(siteFacts){$('geo-site-facts').hidden=!snapshot.details.selected_site;if(snapshot.details.selected_site)$('geo-site-facts').innerHTML=siteFacts({common:snapshot.details.common,site:snapshot.details.selected_site,sectionPrefix:'geo-selected-site'});}
 controls();
}
function renderProviders(){
 const target=$('geo-providers');target.replaceChildren();
 for(const plan of boot.plans.providers){const label=text('label','');const input=document.createElement('input');input.type='checkbox';input.name='provider';input.value=plan.name;input.disabled=!plan.configured;input.dataset.unavailable=String(!plan.configured);label.append(input,document.createTextNode(' '+plan.name+(plan.configured?'':' · non disponibile')));const l=plan.limits;label.append(text('small',`Limite sessione: ${l.session??'non indicato'}; giorno/provider: ${l.provider_day??'non indicato'}; intervallo: ${l.interval_seconds??'non indicato'} s`));target.append(label);}
 if(!boot.plans.providers.length)target.append(text('p','Nessun provider configurato. È disponibile il solo registro civico autorizzato.'));
}
function questionLabel(preview){
 if(!preview?.trim().startsWith('{'))return preview||'Domanda senza anteprima';
 try{const value=JSON.parse(preview);return [value.line1||[value.street,value.civic].filter(Boolean).join(' '),value.city||value.municipality,value.country].filter(Boolean).join(', ')||'Domanda strutturata';}catch{return 'Domanda strutturata (apri i dettagli)';}
}
function renderHistory(){
 const target=$('geo-history');target.replaceChildren();for(const row of history.items){const button=text('button',`${row.created_at} · ${purposes[row.purpose]||'Ricerca'} · ${questionLabel(row.question_preview)}${row.question_truncated?'…':''} · ${actions[row.action]||'Ricerca senza decisione'}`,'button');button.type='button';button.addEventListener('click',()=>run(()=>openReview(row.review_id)));target.append(button);}
 if(!history.items.length)target.append(text('p','Nessuna ricerca registrata per questa scheda.'));
 $('geo-history-prev').disabled=!history.offset;$('geo-history-next').disabled=history.offset+history.limit>=history.total;
}
function renderCandidates(){
 const target=$('geo-candidates');target.replaceChildren();selected=null;candidateMarkers.clear();
 if(!opened){target.append(text('p','Nessuna ricerca aperta.'));return;}
 for(const observation of opened.observations){
  if(observation.stage==='attempt')continue;
  const section=text('div','','geo-candidate');section.append(text('strong',`${providerLabel(observation.provider)} · ${outcomes[observation.outcome]||'Esito da consultare'}`));
  const diagnostic=observation.payload?.diagnostic?.code;section.append(text('small',diagnostic==='retained_review_replay'?'Prove conservate, senza nuove chiamate':diagnostic==='baseline_found'?'Riuso prudente della prova disponibile':diagnostic&&diagnostic!=='succeeded'?'Consulta i riferimenti per il dettaglio dell’esito':''));
  for(const candidate of observation.payload?.candidates||[]){const label=text('label','');const input=document.createElement('input');input.type='radio';input.name='candidate';input.disabled=observation.outcome!=='succeeded'||!!opened.decision;input.dataset.unavailable=String(observation.outcome!=='succeeded');
   input.addEventListener('change',()=>{draftDirty=true;selected={candidate,observation};$('geo-action').value='adopt';highlightCandidate();status('Candidato selezionato. Nessuna posizione è stata sostituita.');});
   label.append(input,document.createTextNode(` ${candidate.label||'Candidato'} · ${precisions[candidate.precision]||'Precisione non indicata'}`));section.append(label);
   section.append(text('small',`${candidate.latitude}, ${candidate.longitude} · ${candidate.method?.startsWith('retained_observation:')?'Prova conservata da '+providerLabel(observation.provider):providerLabel(observation.provider)}`));
   if(candidate.source_ref?.attribution)section.append(text('small',candidate.source_ref.attribution));
   if(approximate(candidate.precision))section.append(text('p',banner(candidate.precision),'geo-banner'));
   const marker=addMarker(candidate,candidate.label||candidate.id,'#ac7626',{bubblingMouseEvents:false});candidateMarkers.set(input,marker);marker?.on('click',()=>{if(!input.disabled)input.click();});
  }target.append(section);
 }
 $('geo-review-details').textContent=JSON.stringify(opened,null,2);controls();
}
async function refresh(){suggestions.invalidate();snapshot=await api('');history=await api('/history');renderPoints();renderHistory();}
async function loadImpact(id){
 impact=null;controls();const target=$('geo-impact');target.replaceChildren(text('p','Caricamento dell’anteprima dei servizi interessati…'));
 if(snapshot.selected_binding_id&&!snapshot.editing?.available&&!opened?.decision){target.replaceChildren(text('p','Prove consultabili in sola lettura. Una nuova anteprima richiede la modifica autorizzata.'));controls();return;}
 const scoped=snapshot.selected_binding_id?'?scope='+encodeURIComponent($('geo-scope').value):'';
 const intentional=!!snapshot.selected_binding_id&&!opened?.decision;
 try{impact=await api('/reviews/'+id+'/impact'+(intentional?'':scoped),intentional?{scope:$('geo-scope').value,offset:0,limit:50}:undefined);}
 catch(error){target.replaceChildren(text('p','Anteprima non disponibile. Le prove caricate restano consultabili.'));controls();throw error;}
 target.replaceChildren(text('p',`${impact.services_total??impact.total} servizi interessati${snapshot.selected_binding_id?' · '+impact.total+' legami':''}. L’anteprima comprende tutto l’insieme, anche oltre questa pagina.`));
 if(impact.requires_detachment){const note=text('p','Con un nuovo punto, la sede condivisa verrà separata solo per questo servizio. Gli altri manterranno il punto precedente.');note.id='geo-detachment-note';target.append(note);}
 const ul=document.createElement('ul');target.append(ul);
 const append=page=>{for(const row of page.items)ul.append(text('li',row.label?[row.label,row.address].filter(Boolean).join(' · '):`Servizio ${row.service_id} · lavoro ${row.working_revision||'assente'} · pubblico ${row.public_revision||'assente'}`));};append(impact);
 if(impact.total>impact.items.length){const more=text('button','Mostra altri servizi interessati','button');more.type='button';let offset=impact.items.length;more.addEventListener('click',()=>run(async()=>{const next=await api('/reviews/'+id+'/impact'+(intentional?'':'?offset='+offset+(snapshot.selected_binding_id?'&scope='+encodeURIComponent(impact.scope):'')),intentional?{scope:impact.scope,offset,limit:50}:undefined);if(next.digest!==impact.digest)throw new Error('Impatti cambiati: riapri l’anteprima.');append(next);offset+=next.items.length;more.hidden=offset>=next.total;}));target.append(more);}
 controls();
}
async function openReview(id){
 opened=await api('/reviews/'+id);renderPoints();renderCandidates();await loadImpact(id);
 controls();status(opened.decision?'Ricerca già decisa. Consulta la ricevuta o riapri le prove alle revisioni attuali.':snapshot.editing?.available?'Ricerca aperta. Valuta le prove e scegli esplicitamente.':'Ricerca consultabile in sola lettura.');
}
$('geo-scope').addEventListener('change',()=>{if(snapshot.selected_binding_id&&opened&&!opened.decision)void run(()=>loadImpact(opened.review.review_id));});
$('geo-search').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const picked=suggestions.selection();const body={...context(),address:picked?.address||{line1:$('geo-query').value,municipality:$('geo-city').value,country:$('geo-country').value},...(picked?{selection:picked.selection}:{}),providers:[...document.querySelectorAll('input[name=provider]:checked')].map(input=>input.value),request_key:crypto.randomUUID()};await mutate('/search',body,async result=>{await refresh();await openReview(result.review.review_id);});});});
$('geo-decision').addEventListener('submit',event=>{event.preventDefault();run(async()=>{
 if(!opened||!impact)throw new Error('Apri prima una ricerca e la relativa anteprima.');
 const action=$('geo-action').value, decision={action,scope:snapshot.context.target_kind==='derived'?'single':$('geo-scope').value,note:$('geo-note').value,verify:$('geo-verify').checked};
 if(action==='adopt'){if(!selected)throw new Error('Seleziona un candidato prima di adottarlo.');decision.observation_id=selected.observation.observation_id;decision.candidate_id=selected.candidate.id;}
 if(action==='manual'){if(!$('geo-latitude').value||!$('geo-longitude').value)throw new Error('Indica entrambe le coordinate manuali.');decision.point={latitude:Number($('geo-latitude').value),longitude:Number($('geo-longitude').value)};decision.precision=$('geo-precision').value;decision.method=$('geo-method').value;}
 if(action==='keep'&&($('geo-precision').value||$('geo-method').value)){decision.precision=$('geo-precision').value;decision.method=$('geo-method').value;}
 if(['adopt','manual','keep'].includes(action)){decision.useful=$('geo-useful').checked;decision.directions=$('geo-directions').value;}
 if(decision.verify){decision.verification_precision=$('geo-verification-precision').value;if(snapshot.context.target_kind!=='derived')decision.address_id=$('geo-verification-address').value;}
 if(action==='defer')decision.reason_code='needs_review';if(action==='no_match')decision.reason_code='no_match';
 const id=opened.review.review_id;await mutate('/reviews/'+id+'/decision',{expected_heads:opened.review.expected_heads,impact_digest:impact.digest,decision,request_key:crypto.randomUUID()},async()=>{await refresh();await openReview(id);draftDirty=false;status('Decisione registrata. La pubblicazione resta un’operazione separata.');});
 });});
$('geo-reconfirm').addEventListener('click',()=>run(async()=>{const body={...context(),source_review_id:opened.review.review_id,request_key:crypto.randomUUID()};await mutate('/reconfirm',body,async result=>{await refresh();await openReview(result.review.review_id);status('Prove riaperte alle revisioni attuali. Nessun provider richiamato.');});}));
for(const [id,direction] of [['geo-history-prev',-1],['geo-history-next',1]])$(id).addEventListener('click',()=>run(async()=>{history=await api('/history?offset='+Math.max(0,history.offset+direction*history.limit));renderHistory();}));
const typed=snapshot.details.addresses.length===1?snapshot.details.addresses[0]:null;
$('geo-query').value=typed?.line1||snapshot.details.address||'';if(typed?.municipality)$('geo-city').value=typed.municipality;if(typed?.country)$('geo-country').value=typed.country;renderProviders();renderPoints();renderHistory();
const suggestions=createGeographySuggestions({context,providers:boot.plans.providers,request:api,status});

const discard=text('button','Scarta le intenzioni locali non confermate','button');discard.type='button';$('geo-status').after(discard);
for(const form of [$('geo-search'),$('geo-decision')])for(const event of ['input','change'])form.addEventListener(event,()=>{draftDirty=true;controls();});
function pendingIntent(){return draftDirty||busy||!!retry;}
function blockImplicitSave(){status('Conferma la decisione, oppure scarta esplicitamente le intenzioni locali prima di cambiare contesto. Nessun punto viene adottato automaticamente.',true);return Promise.resolve(false);}
function renderSiteChoice(){if(!siteSelector)return;siteSelector.update({sites:snapshot.site_context.sites.map(site=>({id:site.binding_id,label:site.label,address:site.address,geography:site.binding_id===snapshot.selected_binding_id?snapshot.geography:site.geography})),selectedId:snapshot.selected_binding_id,availability:busy?'loading':'ready'});}
async function setupSites(){
 if(!snapshot.site_context)return;
 try{
  const [{createSiteSelector},{renderSiteFacts}]=await Promise.all([import('/static/js/features/community/site-selector.js'),import('/static/js/features/community/site-facts.js')]);
  siteFacts=renderSiteFacts;$('geo-site-selector').hidden=false;
  siteSelector=createSiteSelector({host:$('geo-site-selector'),onSelect:async id=>{if(pendingIntent()){await blockImplicitSave();return false;}const destination=new URL(location.href);destination.searchParams.set('binding',id);location.assign(destination);return false;}});
  renderSiteChoice();renderPoints();
 }catch{status('Selettore delle sedi non disponibile in questa composizione. Le prove restano conservate.',true);}
}
discard.addEventListener('click',()=>{if(busy)return;retry=null;draftDirty=false;selected=null;suggestions.invalidate();$('geo-decision').reset();renderPoints();renderCandidates();status('Intenzioni locali scartate. Le prove già registrate restano conservate.');});
window.addEventListener('beforeunload',event=>{if(pendingIntent()){event.preventDefault();event.returnValue='';}});
document.addEventListener('click',event=>{const link=event.target.closest('a[href]');if(!link||!pendingIntent()||event.metaKey||event.ctrlKey||link.target==='_blank'||link.getAttribute('href').startsWith('#'))return;event.preventDefault();void blockImplicitSave();},true);
if(document.querySelector('[data-preparation]'))import('/static/js/features/community/context-links.js').then(({registerContextEditor})=>registerContextEditor({dirty:pendingIntent,save:blockImplicitSave})).catch(()=>status('Protezione locale attiva: conferma o scarta le intenzioni prima di cambiare contesto.',true));

controls();
void setupSites();
