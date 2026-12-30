import {escapeHtml} from '/static/js/format.js'
import {egiStyle} from './egi/basemap/style-egi.mjs'
const esc=x=>escapeHtml(String(x??''))
export function mappingDialog({p,raw,fields,labels,modal,actions,options}){
 const names={...labels,identity:'Riferimento fonte',labels:'Prestazioni',address:'Indirizzo'}
 const columns=p.columns.map((name,i)=>({name,i,field:Object.keys(p.mapping).find(k=>p.mapping[k]===name)}))
 const known=columns.filter(c=>c.field),other=columns.filter(c=>!c.field)
 const row=({name,i,field})=>{
  const examples=[...new Set(raw.map(r=>String(r[name]??'').trim()).filter(Boolean))].slice(0,2)
  return `<label class="mappingRow"><span>${esc(name)}<small>${esc(examples.map(x=>x.slice(0,62)).join(' · ')||'Nessun valore')}</small></span><select data-col="${i}">${options([['','Solo originale'],...Object.keys(fields).map(k=>[k,names[k]||k])],field||'')}</select></label>`
 }
 modal('Dove vanno queste informazioni?',`<p>${other.length?'Controlla le colonne senza associazione.':'Tutte le colonne sono state riconosciute.'} Le colonne lasciate in «Solo originale» restano disponibili nel file.</p>
 <form id="mapping">${other.map(row).join('')}${known.length?`<details ${!other.length?'open':''}><summary>Colonne riconosciute · ${known.length}</summary>${known.map(row).join('')}</details>`:''}</form>
 <div id="mappingPreview" aria-live="polite"></div><small>L’associazione verrà proposta anche per i file con le stesse intestazioni.</small>${actions('Applica associazioni','mapColumns')}`)
 const form=document.querySelector('#mapping'),preview=document.querySelector('#mappingPreview')
 function update(){
  const entries=[...form.querySelectorAll('select')].filter(s=>s.value).map(s=>[s.value,p.columns[s.dataset.col]])
  const map=Object.fromEntries(entries)
  const conflict=entries.find(([k,v])=>map[k]!==v)
  const problem=conflict?'Hai scelto due colonne per «'+names[conflict[0]]+'». Scegline una sola.':!map.name?'Scegli una colonna per il nome del servizio.':''
  preview.innerHTML=problem?esc(problem):`<b>Prima riga · ${esc(raw[0][map.name]||'Nome mancante')}</b>${entries.filter(([k])=>k!=='name').map(([k,v])=>`<div>${esc(names[k]||k)} · ${esc(String(raw[0][v]??'').slice(0,90)||'—')}</div>`).join('')}`
  document.querySelector('[data-action="mapColumns"]').disabled=!!problem
  return map
 }
 form.onchange=update
 update()
 return update
}
export function catalogPoints(x){
 const changes=new Map(x.diff.map(d=>[d.card.key,d.previous?'Aggiornato':'Nuovo']))
 const sites=new Map()
 for(const c of x.items){
  if(!c.point)continue
  const key=c.point.join(',')
  if(!sites.has(key))sites.set(key,{point:c.point,items:[]})
  sites.get(key).items.push({name:c.name,state:changes.get(c.key)||'Invariato'})
 }
 return [...sites.values()]
}
export function previewMap(dialog,sites){
 const node=dialog.querySelector('.catalogMap')
 if(!node||!sites.length)return
 const details=node.closest('details'),status=details.querySelector('small')
 let map,closed=false
 const cleanup=()=>{closed=true;map?.remove();observer.disconnect()}
 const observer=new MutationObserver(()=>{if(!node.isConnected)cleanup()})
 observer.observe(dialog,{childList:true})
 dialog.addEventListener('close',cleanup,{once:true})
 details.ontoggle=async()=>{
  if(!details.open||closed)return
  if(map){map.resize();return}
  try{
   const lib=await import('./egi/maplibre/maplibre-gl.mjs')
   if(closed)return
   lib.addProtocol('pmtiles',new window.pmtiles.Protocol().tile)
   const style=egiStyle(new URL('/static/egi/basemap',location.origin).href)
   style.sources={roma:style.sources.roma}
   style.layers=style.layers.filter(l=>(!l.source||l.source==='roma')&&l.type!=='fill-extrusion')
   map=new lib.Map({container:node,style,center:[12.49,41.89],zoom:11,minZoom:9,maxZoom:18,attributionControl:false,renderWorldCopies:false})
   map.addControl(new lib.NavigationControl({showCompass:false}),'top-left')
   map.on('error',()=>{status.textContent='Cartografia locale incompleta. Verifica le schede nell’elenco.'})
   const bounds=new lib.LngLatBounds()
   for(const {point,items} of sites){
    const xy=[point[1],point[0]]
    bounds.extend(xy)
    const el=document.createElement('button')
    el.type='button';el.className='catalogDot'
    el.dataset.changed=items.some(i=>i.state!=='Invariato')
    const text=items.map(i=>i.state+' · '+i.name).join('\n')
    el.setAttribute('aria-label',text)
    new lib.Marker({element:el}).setLngLat(xy).setPopup(new lib.Popup({maxWidth:'250px'}).setText(text)).addTo(map)
   }
   map.fitBounds(bounds,{maxZoom:16,padding:35,duration:0})
   status.textContent='Cartografia locale · © OpenStreetMap / Protomaps'
  }catch{status.textContent='Anteprima geografica non disponibile. Verifica le schede nell’elenco.'}
 }
}
