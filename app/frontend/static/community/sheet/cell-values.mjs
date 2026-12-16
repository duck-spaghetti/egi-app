import {referenceLabel} from './item-reference.mjs';
/** Present canonical contact/hour arrays without changing their stored JSON or evidence. */
import {structuredKind,emptyCell} from './model.mjs';
const days=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
const names=['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];
const icons={phone:['☎','Telefono'],whatsapp:['WA','WhatsApp'],email:['✉','Email'],website:['↗','Sito web'],other:['•','Altro']};

/** Render a compact escaped cell; unknown/manual formats remain literal human text. */
export function renderCellValue(field,value,esc){
 if(field==='external_id')return esc(value);
 let items;try{items=typeof value==='string'?JSON.parse(value):value;}catch{return esc(value);}
 if(emptyCell(items))return '';
 if(!Array.isArray(items))return esc(value);
 const kind=structuredKind(items);
 if(kind==='contacts'){
  return `<span class="structured-list contact-list">${items.map(item=>{const [icon,title]=icons[item.tipo]||icons.other;return `<span class="contact-chip"><span class="contact-icon" role="img" aria-label="${title}">${icon}</span><span class="contact-body">${item.label?`<span class="contact-label">${esc(item.label)}</span>`:''}<span class="contact-value">${esc(item.value)}</span><small class="item-reference">${esc(referenceLabel(item))}</small></span></span>`;}).join('')}</span>`;
 }
 if(kind==='hours'){
  const groups=new Map();
  for(const item of items){const key=JSON.stringify([item.from,item.to,!!item.end_next_day,item.label||'',item.association||{},item.reference||{kind:'service'}]);if(!groups.has(key))groups.set(key,{...item,days:[]});groups.get(key).days.push(days.indexOf(item.day));}
  return `<span class="structured-list">${[...groups.values()].sort((a,b)=>Math.min(...a.days)-Math.min(...b.days)||a.from.localeCompare(b.from)).map(group=>{const indexes=[...new Set(group.days)].sort((a,b)=>a-b),consecutive=indexes.length>2&&indexes.every((day,index)=>index===0||day===indexes[index-1]+1),label=consecutive?names[indexes[0]]+'–'+names[indexes.at(-1)]:indexes.map(day=>names[day]).join(', ');return `<span class="schedule-chip"><span class="schedule-days">${label}</span><span>${esc(group.from)}–${esc(group.to)}${group.end_next_day?' (+1 giorno)':''}<small class="item-reference">${esc(referenceLabel(group))}</small>${group.label?`<span class="schedule-label">${esc(group.label)}</span>`:''}${group.association?`<span class="schedule-label">${esc(Object.entries(group.association).map(([k,v])=>({course:'Corso',level:'Livello',scope:'Ambito',activity:'Attività',audience:'Destinatari',note:'Nota',validity:'Validità',source_label:'Etichetta'}[k]||k)+': '+(typeof v==='string'?({office:'Segreteria',registration:'Iscrizioni',contact_availability:'Disponibilità del recapito',lesson:'Lezione',service:'Servizio',unspecified:'Da chiarire'}[v]||v):JSON.stringify(v))).join(' · '))}</span>`:''}</span></span>`;}).join('')}</span>`;
 }
 return esc(value);
}

/** Distinguish broad need from an optional interpreted offer instead of flattening both axes. */
export function renderTaxonomy(row,esc){
 const proposals=row.taxonomyReceipt?.proposals;if(!proposals)return esc(row.category||'');
 const labels=(row.category||'').split(' · '),items=proposals.map((proposal,index)=>({...proposal,label:proposal.label||labels[index]||proposal.category}));
 return `<span class="taxonomy-proposals">${['need','offer'].map(axis=>`<span><small>${axis==='need'?'Bisogno':'Offerta specifica'}</small><b>${items.filter(item=>item.category.startsWith(axis+':')).map(item=>esc(item.label)).join(' · ')||'Non determinata'}</b></span>`).join('')}</span><details><summary>Motivazioni e prove</summary>${items.map(item=>`<p><b>${esc(item.label)}</b>: ${esc(item.reason)}</p>${item.supports.map(support=>`<blockquote>${esc(support.quote)}</blockquote>`).join('')}`).join('')}${(row.taxonomyReceipt.limitations||[]).map(text=>`<p class="hint">${esc(text)}</p>`).join('')}</details>`;
}
