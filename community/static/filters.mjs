const values={
 category:r=>[r.category],
 offer:r=>r.offers,
 organization:r=>[r.organization],
 source:r=>(r.source||'').split(' · ').map(s=>s.trim())
}

export function prepareFilters(rows,query,params,render){
 const filters=document.querySelector('#filters')
 const toggle=document.querySelector('#filterToggle')
 const controls=[...filters.querySelectorAll('select')]
 function show(open){
  filters.hidden=!open
  toggle.setAttribute('aria-expanded',String(open))
 }
 for(const select of controls){
  const options=new Set(rows.flatMap(values[select.name]).filter(Boolean))
  for(const name of [...options].sort((a,b)=>a.localeCompare(b,'it')))select.add(new Option(name,name))
  if(options.has(params.get(select.name)))select.value=params.get(select.name)
  select.onchange=render
 }
 show(controls.some(c=>c.value))
 toggle.onclick=()=>show(filters.hidden)
 document.querySelector('#resetFilters').onclick=()=>{
  controls.forEach(c=>c.value='')
  query.value=''
  render()
 }
 return url=>{
  const active=controls.filter(c=>c.value)
  toggle.textContent=active.length?'Filtri · '+active.length:'Filtri'
  for(const select of active)url.set(select.name,select.value)
  return row=>active.every(c=>values[c.name](row).includes(c.value))
 }
}

export function bindExport(cid,ids,onError,scope){
 const button=document.querySelector('#export')
 button.disabled=!ids.length
 button.textContent='Esporta erogazioni ('+ids.length+') ↓'
 button.onclick=async()=>{
  try{
   const response=await fetch('/community/cataloghi/'+encodeURIComponent(cid)+'/erogazioni.csv'+(scope?.size?'?'+scope:''),{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(ids)
   })
   if(!response.ok)throw Error('Esportazione non riuscita. Riprova.')
   const link=document.createElement('a')
   link.href=URL.createObjectURL(await response.blob())
   link.download='service_at_location.csv'
   link.click()
   setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }catch(error){onError('Esporta erogazioni',error.message)}
 }
}
