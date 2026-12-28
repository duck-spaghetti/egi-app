import {escapeHtml as esc} from '/shared/js/format.js'
import {renderServiceCard} from './service-card.mjs?v=22.6'
export {bindSections} from './service-card.mjs?v=22.6'
import {intervals,contact} from './operator-values.mjs'
import {lookup} from './operator-terms.mjs'

const palette={
 'Cibo':['mangiare','#b95815'],'Salute':['salute','#b91c47'],'Istruzione':['istruzione','#197967'],
 'Ospitalità':['dormire','#2d5f3f'],'Igiene':['lavarsi','#1e6091'],'Lavoro':['lavoro','#5265a4'],
 'Ascolto e orientamento':['orientamento','#39699a'],'Protezione':['violenza','#82466d'],
 'Supporto legale e documenti':['documenti_diritti','#4a3b8c'],'Beni essenziali':['vestiti_coperte','#935a1b']
}
const fullDays=['Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato','Domenica']
const dayNames=['lun','mar','mer','gio','ven','sab','dom']
const delivery={mobile:'Servizio itinerante',remote:'Servizio a distanza',check:'Modalità da verificare'}
const phrase=x=>String(x||'').trim()
const unique=values=>[...new Set(values.filter(Boolean))]
const channels={phone:'phone',email:'email',site:'website'}

export function unresolved(row){
 return unique((row.labels||[]).filter(label=>{
  const meanings=row.mergedMeanings?.[label]
  if(Array.isArray(meanings))return meanings.some(term=>term!==''&&!row.terms.includes(term))
  const decision=row.decisions?.[label]
  if(decision&&(!decision.term||row.terms.includes(decision.term)))return false
  return !row.terms.includes(row.guideTerms?row.guideTerms[label]:lookup.get(label.trim().toLocaleLowerCase('it')))
 }))
}
function sourceLabels(c){
 return [c,...(c.merged||[]),...Object.values(c.sharedRefs||{})].map(x=>[x.source,x.edition,'Riga '+x.row].filter(Boolean).join(' · '))
}
function contacts(c){
 return Object.entries(channels).flatMap(([key,channel])=>(c[key]||[]).map(raw=>{
  const [kind,value]=contact(key,raw)
  const unsafe=kind==='Testo fonte'||(key==='phone'&&/\s[-–]\s/.test(raw))
  return {channel:unsafe?'other':channel,value:unsafe?raw:value,display:raw,
   purpose:c.scope&&c.scope!=='Servizio'?c.scope:''}
 }))
}
// A service can be reached along multiple paths. Array order is not a classification.
export function classification(c,terms){
 const paths=c.terms.map(term=>({term,choices:[...new Map((terms[term]||[]).map(pair=>[JSON.stringify(pair),pair])).values()]}))
 const known=paths.filter(p=>p.choices.length===1)
 const categories=unique(known.map(p=>p.choices[0][0]))
 const possible=unique(paths.flatMap(p=>p.choices.map(([label])=>label)))
 const label=categories.length>1?'Più categorie':categories[0]||
  (possible.length>1?'Categoria da verificare':possible[0]||'Da classificare')
 const kind=categories.length>1?'':known[0]?.choices[0][1]||known[0]?.term||c.terms[0]||''
 return {label,kind,possible,categories}
}
const categoryStyle=label=>palette[label]||['multiservizi','#666057']
function identity(c,terms){
 const {label,kind,possible,categories}=c.taxonomy||classification(c,terms)
 const [symbol,color]=categoryStyle(label)
 const category={id:1,label,color,icon_path:'icons/categories/'+symbol+'.svg'}
 const shortName=!c.taxonomy&&!c.sharedRefs&&c.place&&c.name.startsWith(c.place+' · ')?c.place:c.name
 const title=shortName||c.organization||'Nome da indicare'
 return {category,title,kind,possible,categories}
}
export function nativeRecord(c,terms){
 const {category,title,kind,possible,categories}=identity(c,terms)
 const restricted=!!(c.protected||c.restrictedSite)
 const onsite=!restricted&&c.mode==='onsite'
 const address=onsite?[[c.street,c.number].filter(Boolean).join(', '),[c.postal,c.city,c.province].filter(Boolean).join(' '),c.country==='IT'?'Italia':''].filter(Boolean).join(', '):''
 const where=restricted?'Posizione riservata':onsite?(address||'Indirizzo da verificare'):delivery[c.mode]
 const structured=c.hours&&c.scope==='Servizio'?intervals(c.hours):[]
 const schedules=c.hours?[structured.length?{scope:'service',intervals:structured}:
   {scope:'note',text:(c.scope&&c.scope!=='Servizio'?c.scope+' · ':'')+c.hours}]:[]
 const hours_display=structured.length?{timezone:'Europe/Rome',days:dayNames.map((day,i)=>({
  day,label:fullDays[i],intervals:structured.filter(s=>s.weekday===i+1).map(s=>({opens_raw:s.start,closes_raw:s.end}))
 }))}:null
 const channels=contacts(c)
 const conditions=[['access',c.access],['audience',c.audience]].filter(([,v])=>v).map(([type,text])=>({type,text}))
 const details={description:phrase(c.description),conditions,schedules,contacts:channels,
  costs:c.cost?[{state:'unknown',text:c.cost}]:[],
  prestations:c.terms.map(label=>({label,category:terms[label]?.length===1?terms[label][0][0]:''}))}
 const raw={data_status:'egi_live_trial',category,facility_name:title,name:c.name,
  organization_raw:c.organization,offers:kind?[{label:kind}]:[],hours_display,
  placement:onsite?{}:{section:'directory'},geography:onsite&&!c.point&&c.checkPosition!==false?{state:'to_verify'}:null,
  catalogue_details:details,sources:(c.sourceNames??sourceLabels(c)).map(source_name=>({source_name}))}
 return {raw,address:where,title:kind||title,id:c.key,category,category_id:category.id,
  contacts:channels.filter(x=>x.channel!=='other').map(x=>({type:x.channel,value:x.value,label:x.display})),
  onsite,restricted,possible,categories}
}

export function serviceHTML(c,terms,{editor=false,canEdit=false,need='',now=new Date()}={}){
 const poi=nativeRecord(c,terms)
 const unassigned=editor?unresolved(c):[]
 const ambiguous=!poi.categories.length&&poi.possible.length>1
 const needsReview=unassigned.length||!c.terms.length||ambiguous
 const heading=!c.terms.length?'Nessuna prestazione associata':unassigned.length?'Da confrontare con la fonte':'Prestazione presente in più categorie'
 const needLine=need?`<p class="needLine">Bisogno indicato · ${esc(need)}</p>`:''
 const review=editor&&needsReview?`<aside class="labelReview"><strong>${heading}</strong>
  ${unassigned.length?`<p>${unassigned.map(esc).join(' · ')}</p>`:''}${needLine}
  ${canEdit?`<button data-action="reviewTerms:${esc(c.row)}">Rivedi prestazioni</button>`:''}</aside>`:''
 const contexts=poi.categories.length>1?`<p class="categoryList"><strong>Categorie</strong><br>${poi.categories.map(esc).join(' · ')}</p>`:''
 const original=unique([c.kind,...(c.labels||[]),editor&&!needsReview?need:''])
 const labels=original.length?`<p class="originalLabels"><strong>Diciture originali</strong><br>${original.map(esc).join(' · ')}</p>`:''
 return renderServiceCard(poi,c,{review,contexts,labels,now})
}

// Only use fields already exposed by the current catalogue or moderation endpoint.
export function publishedCard(r){
 const split=value=>String(value||'').split(' · ').map(x=>x.trim()).filter(Boolean)
 const label=r.category||'Da classificare'
 const terms=r.offers||split(r.prestations)
 const c={
  key:r.service_id,name:r.name,organization:r.organization,terms,
  taxonomy:{label,kind:terms[0]||'',categories:[label],possible:[label]},
  checkPosition:Object.hasOwn(r,'point'),
  street:r.address,place:r.place,point:r.point,mode:r.address||r.place||r.point?'onsite':'check',
  description:r.description,hours:r.hours||r.schedules,cost:r.cost||r.costs,
  access:r.conditions||r.access,audience:r.audience,sourceNames:split(r.source),
  phone:[],email:[],site:[]
 }
 for(const value of unique([...split(r.contacts),...split(r.phones)])){
  const key=/^https?:/i.test(value)?'site':value.includes('@')?'email':'phone'
  c[key].push(value)
 }
 return serviceHTML(c,Object.create(null))
}
