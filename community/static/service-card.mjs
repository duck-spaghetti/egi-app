import {createPresentation} from '/static/js/features/services/presentation.js?v=22.6'
import {escapeHtml as esc} from '/static/js/format.js'
import {transportGroups} from '/static/js/features/transport/badges.js'

const view=createPresentation({
 snapshot:()=>({lang:'it',categories:[],userLoc:null}),
 context:{profile:{timezone:'Europe/Rome'},localCatalogue:{mode:'trial'}},
 translate:(key,params,fallback)=>key==='map.evidence.introduction'
  ?'Orari e disponibilità sono indicazioni della fonte. Verifica con il servizio.'
  :fallback
})
const contactChannels={Telefono:'phone',Email:'email',Sito:'website'}

/** Return only extracted channels from a proposal that was applied to the worksheet. */
export function appliedContacts(extensions){
 const origin=extensions.worksheet_tool_origins?.contacts
 return origin?.tool==='wand-v1'&&Array.isArray(origin.parsed)?origin.parsed:[]
}

export function mappedContacts(extensions){
 return extensions.worksheet_mapping?.contact_fields||[]
}

/** Read the latest explicit website association, with the original import as fallback. */
export function mappedWebsite(extensions){
 return extensions.worksheet_website?extensions.worksheet_website.value:extensions.worksheet?.site
}

/** Keep worksheet contact lists consistent with the preview's channel mapping. */
export function contactLists(extensions,canonical=[]){
 const fields=appliedContacts(extensions)
 const values=[...canonical,...[...fields,...mappedContacts(extensions)].map(field=>({channel:contactChannels[field.label],value:field.value}))]
 const forChannel=(...channels)=>[...new Set(values.filter(field=>channels.includes(field.channel)&&field.value).map(field=>field.value))]
 return {phone:forChannel('phone'),email:forChannel('email'),
  site:[...new Set([...forChannel('website','web'),mappedWebsite(extensions)].filter(Boolean).map(value=>
   /^www\./i.test(value)?'https://'+value:value))]}
}

/** Render extracted contact proposals with the same contact rows as Map. */
export function proposedContacts(fields){
 const contacts=fields.filter(field=>contactChannels[field.label]).map(field=>({
  channel:contactChannels[field.label],value:field.label==='Sito'&&/^www\./i.test(field.value)?'https://'+field.value:field.value,
  display:field.value,purpose:field.note,evidence:[]
 }))
 const notes=fields.filter(field=>!contactChannels[field.label]).map(field=>
  `<p class="source-contact-literal">${esc(field.value)}<small>${esc(field.label)}</small></p>`).join('')
 let body=''
 if(contacts.length){
  const template=document.createElement('template')
  template.innerHTML=view.renderContactsSection({raw:{data_status:'egi_canonical_provisional',r2_detail:{contacts}}})
  for(const link of template.content.querySelectorAll('a.contact-row')){
   const row=document.createElement('div')
   row.className=link.className
   if(link.title)row.title=link.title
   link.querySelector('.contact-row-go')?.remove()
   row.append(...link.childNodes)
   link.replaceWith(row)
  }
  body=template.content.querySelector('.r2-contacts')?.outerHTML||''
 }
 return `<div class="nativeService worksheet-contact-preview">${body}${notes}</div>`
}

/** Normalize catalogue capitals while preserving mixed-case street names and Roman numerals. */
export function civicDisplay(value=''){
 return value.replace(/[\p{L}]+/gu,(word,index)=>{
  if(word!==word.toLocaleUpperCase('it')||/^[IVXLCDM]+$/.test(word)&&word.length>1)return word
  const lower=word.toLocaleLowerCase('it')
  if(index&&['di','de','del','della','delle','dei','degli','dello','da','dal','al','alla','d'].includes(lower))return lower
  return lower[0].toLocaleUpperCase('it')+lower.slice(1)
 })
}

export function geographicEvidence(row){
 const stops=new Map()
 for(const line of row.lines||[]){
  const name=line.stop_name||'Fermata'
  const key=line.stop_id||name
  if(!stops.has(key))stops.set(key,{name,lines:[]})
  stops.get(key).lines.push({...line,mode:line.mode||'bus'})
 }
 const items=[...stops.values()].map(({name,lines})=>`<li><strong>${esc(name)}</strong>
  <div>${transportGroups(lines,{collapse:false})}</div></li>`).join('')
 const point=row.point
 const accuracy={entrance:'Civico censito',building:'Edificio',street:'Via',approximate:'Posizione approssimata',
  civic_estimate:'Civico stimato',manual:'Verifica manuale'}
 const address=row.normalized_address||[
  [point.address_fields?.street,point.address_fields?.civic].filter(Boolean).join(' '),point.address_fields?.city
 ].filter(Boolean).join(', ')||row.address
 return `<div class="worksheet-geo-result"><strong>${esc(civicDisplay(address))}</strong>
  <div>${esc(point.latitude.toFixed(5))}, ${esc(point.longitude.toFixed(5))} · ${esc(accuracy[point.precision]||'Precisione non indicata')}</div>
  <small>${esc(point.attribution)}</small>
  ${row.postal_code?`<small>CAP ${esc(row.postal_code)} · ${row.postal_source==='ANNCSU'?'ANNCSU':'Dalla fonte'}</small>`:''}
  ${items?`<details class="worksheet-stops-disclosure"><summary>${stops.size} ${stops.size===1?'fermata vicina':'fermate vicine'}</summary>
   <ul class="worksheet-geo-stops" aria-label="Linee vicine">${items}</ul></details>`:
   `<div>${row.transport==='available'?'Nessuna fermata trovata':'Dati trasporto non disponibili'}</div>`}</div>`
}

function arrive(poi,c){
 const mode=poi.onsite?'Come arrivare':'Modalità'
 const place=poi.onsite&&c.place?`<strong>${esc(c.place)}</strong><br>`:''
 const stops=poi.onsite&&c.point?c.near?.stops||[]:[]
 const transport=stops.length?`<h4>Fermate vicine</h4>${stops.map(s=>`<div class="stopRow"><b>${esc(s.name)}</b><span>${esc(s.metres)} m</span><small>${esc(s.lines.join(' · '))}</small></div>`).join('')}<small>Roma Mobilità · Distanze in linea d’aria</small>`:''
 const note=poi.onsite&&c.geo?`<p class="geoNote">${esc(c.geo)}</p>`:''
 return `<section class="service-section" id="sec-arrivare"><h3>${mode}</h3><p>${place}${esc(poi.address)}</p>${note}${transport}</section>`
}
// Use Map's section renderers in both dialogs and inline panels.
export function renderServiceCard(poi,c,{review='',contexts='',labels='',now=new Date(),visible,additions={}}={}){
 const header=view.renderServiceHeader(poi,{now})
 const append=(section,html)=>html?section.replace('</section>',()=>html+'</section>'):section
 const section=(id,html)=>!visible||visible.has(id)?append(html,additions[id]):''
 const base=view.renderInfoSection(poi)
 const info=section('info',append(review||additions.info?base.replace('<p>La fonte non fornisce altre informazioni.</p>',''):base,review+contexts))
 const anchors=view.renderServiceAnchors(poi).replace('Come arrivare',poi.onsite?'Come arrivare':'Modalità')
 const sources=!poi.raw.sources.length&&!labels?'':section('fonti',append(view.renderSourcesSection(poi),labels))
 const hours=view.renderHoursSection(poi,now)
 const contacts=view.renderContactsSection(poi)
 return `<article class="nativeService">${header}<div class="service-anchors" role="navigation" aria-label="Sezioni della scheda">${anchors}</div>
 <div class="cardBody">${info}${section('orari',additions.orari?hours.replace('<p>Orari non indicati.</p>',''):hours)}${section('contatti',
  additions.contatti?contacts.replace('<p>Contatti non indicati.</p>',''):contacts)}${section('arrivare',arrive(poi,c))}${sources}</div></article>`
}

export function bindSections(scroll){
 const card=scroll.querySelector('.nativeService')
 const nav=card.querySelector('.service-anchors')
 for(const button of nav.querySelectorAll('[data-jump]')){
  if(!card.querySelector('#sec-'+button.dataset.jump))button.remove()
 }
 const buttons=[...nav.querySelectorAll('button')]
 if(!buttons.length){nav.hidden=true;return}
 const sections=buttons.map(b=>card.querySelector('#sec-'+b.dataset.jump))
 const mark=index=>buttons.forEach((b,i)=>{
  b.classList.toggle('on',i===index)
  if(i===index)b.setAttribute('aria-current','location')
  else b.removeAttribute('aria-current')
 })
 const offset=()=>scroll.getBoundingClientRect().top+(scroll.querySelector('.previewBar')?.offsetHeight||0)+nav.offsetHeight
 let target=null
 const sync=()=>{
  const idx=sections.findLastIndex(s=>s.getBoundingClientRect().top<=offset()+12)
  const bottom=scroll.scrollTop>0&&scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-2
  if(bottom&&target!==null)return mark(target)
  target=null
  mark(bottom?buttons.length-1:Math.max(idx,0))
 }
 scroll.onscroll=sync
 for(const button of card.querySelectorAll('[data-jump]'))button.onclick=()=>{
  const idx=buttons.findIndex(b=>b.dataset.jump===button.dataset.jump)
  target=idx
  scroll.scrollTop+=sections[idx].getBoundingClientRect().top-offset()
  mark(idx)
 }
 scroll.scrollTop=0
 mark(0)
}

// Optional trusted markup, keyed by service field. Missing values still accept proposals.
export function attachFields(container,blocks){
 const card=container.querySelector('.nativeService')
 const targets={name:'.service-title',address:'.service-where',organization:'.service-summary',
  schedules:'#sec-orari',contacts:'#sec-contatti',phones:'#sec-contatti',
  lat:'#sec-arrivare',lng:'#sec-arrivare',access:'[data-map-field-group="conditions"]'}
 for(const [key,html] of Object.entries(blocks)){
  const target=card.querySelector(targets[key]||`[data-map-field-group="${key}"]`)
  if(!target||target.matches('section')){
   (target||card.querySelector('#sec-info')).insertAdjacentHTML('beforeend',html)
  }else{
   const end=target.matches('h4')?target.nextElementSibling:target
   ;(end||target).insertAdjacentHTML('afterend',html)
  }
 }
}
