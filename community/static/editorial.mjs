/** Initialize one private area with an explicit catalogue selection. */
import {$,cid,desk,dialog,guard,post} from './desk-client.mjs'

const select=$('#catalog-select')
if(select)select.onchange=()=>{
 const next=new URL(location.href)
 if(select.value)next.searchParams.set('catalogue_id',select.value)
 else next.searchParams.delete('catalogue_id')
 for(const name of ['report','territory_id','adoption','release'])next.searchParams.delete(name)
 location.assign(next)
}
if($('#new-catalogue'))$('#new-catalogue').onclick=()=>{
 const request_id=crypto.randomUUID()
 dialog('Nuovo catalogo',[
  {name:'title',label:'Nome del catalogo',limit:160},
  {name:'slug',label:'Identificativo breve',limit:100,pattern:'[a-z0-9][a-z0-9_\\-]{0,99}'}
 ],'Crea catalogo',data=>post('create',{request_id,...data}),
  result=>location.assign(desk+'/cataloghi?catalogue_id='+result.catalogue_id),
  'Il catalogo nasce privato, senza territori e con le segnalazioni pubbliche disattivate.')
}
if($('#reviewer-view')){
 await guard(async()=>{const area=await import('./reviewer.mjs');await area.start()})()
}else if(cid){
 $('#desk-view').hidden=false
 $('#choose-hint').hidden=true
 await guard(async()=>{
  const area=await (document.body.dataset.page==='moderazione'?import('./queue.mjs'):import('./releases.mjs'))
  await area.start()
 })()
}
