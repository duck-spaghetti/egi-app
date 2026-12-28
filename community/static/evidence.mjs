import {escapeHtml as esc} from '/shared/js/format.js'

function sourceLink(source){
 try{
  const url=new URL(source)
  if(['http:','https:'].includes(url.protocol))return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(url.hostname)} ↗</a>`
 }catch{}
 return esc(source||'')
}

export function evidence(item){
 const rows=item.evidence||[]
 return `<div class="proof">${rows.map(e=>{
  const quote=e.selected_quote||e.text
  return `<section><b>${sourceLink(e.source)}</b> <small>${esc((e.acquired_at||'').slice(0,10))}</small>
   <blockquote>${esc(quote||'Estratto non disponibile')}</blockquote>
   ${e.text&&quote!==e.text?'<details><summary>Contesto</summary><p>'+esc(e.text)+'</p></details>':''}
   <small>${esc([e.artifact,e.locator].filter(Boolean).join(' · '))}</small></section>`
 }).join('')||'Nessuna evidenza allegata.'}</div>`
}
