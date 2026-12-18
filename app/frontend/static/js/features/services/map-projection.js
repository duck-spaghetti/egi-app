/** Load B121's private thin projection without adopting partial rows or metadata. */
export async function loadMapProjection({request,language,token,progress,check,signal,onJob}){
 const base='/api/community/map-projections';
 const prepared=await request(base,{method:'POST',headers:{'Content-Type':'application/json','X-EGI-Local-Token':token},body:JSON.stringify({language})});
 let status=prepared;
 if(typeof status.job_id!=='string'||status.projection_schema_version!==1)throw failure();
 const job=status.job_id;const lease=prepared.lease_id;if(typeof lease!=='string')throw failure();onJob(job,lease);
 const trace={job_id:job,cache_reused:prepared.cache_reused===true,build_started_at:prepared.build_started_at,ready_at:prepared.ready_at};
 while(status.state!=='ready'){
  if(status.state!=='building')throw failure();
  progress?.({context_key:status.context_key,catalogue_revision:status.catalogue_revision,loaded:0,total:status.total});
  await pause(signal);check();
  status=await request(`${base}/${encodeURIComponent(job)}`);
  if(status.job_id!==job||status.projection_schema_version!==1)throw failure();
 }
 const pages=[];let first=await request(`${base}/${encodeURIComponent(job)}/chunks?offset=0&limit=200`);
 validate(first,job,0);if(first.total!==status.total)throw failure();pages.push(first);
 for(let offset=first.coverage.next_offset;offset!==null;){
  const offsets=[];for(let i=0;i<3&&offset!==null;i++){
   offsets.push(offset);offset=offset+200<first.total?offset+200:null;
  }
  const group=await Promise.all(offsets.map(start=>request(`${base}/${encodeURIComponent(job)}/chunks?offset=${start}&limit=200`)));
  for(const [index,page] of group.entries()){validate(page,job,offsets[index]);if(page.total!==first.total||page.row_ids_sha256!==first.row_ids_sha256||page.row_order_sha256!==first.row_order_sha256)throw failure();pages.push(page);}
  progress?.({context_key:first.context_key,catalogue_revision:first.catalogue_revision,loaded:pages.reduce((n,page)=>n+page.items.length,0),total:first.total});
  check();
 }
 const rows=pages.flatMap(page=>page.items),ids=rows.map(row=>String(row.id));
 if(rows.length!==first.total||new Set(ids).size!==rows.length)throw failure();
 const bytes=new globalThis.TextEncoder().encode([...ids].sort().join('\n'));
 const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 const hash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('');
 if(hash!==first.row_ids_sha256)throw failure();
 const ordered=await globalThis.crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(ids.join('\n')));
 const orderHash=[...new Uint8Array(ordered)].map(value=>value.toString(16).padStart(2,'0')).join('');
 if(orderHash!==first.row_order_sha256)throw failure();
 check();
 return {vocabulary:first.vocabulary,rows:rows.map(row=>inflateMapRow(row,first)),
  page:{...first,items:undefined,projection_cache:{...trace,ready_at:status.ready_at},loaded_coverage:{pages:pages.map(page=>page.coverage),loaded_rows:rows.length,total:first.total,complete:true}}};
}

/** Recreate ordinary adapter aliases in memory, never as a second wire payload. */
export function inflateMapRow(row,envelope){
 if(typeof row.id!=='string'||!Array.isArray(row.sites))throw failure();
 const places=row.sites.map(site=>({...site,id:site.site_id}));
 return {...row,item_id:envelope.mode==='trial'?row.id:null,context_key:envelope.context_key,catalogue_revision:envelope.catalogue_revision,
  row_schema_version:1,mode:envelope.mode,preparation_id:envelope.preparation_id,access_scope:'local',
  address:typeof row.address==='string'?row.address:places.length===1?places[0].address:'',places,site_count:places.length,
  place:places.length===1?places[0]:places.length===0?{id:null,address:typeof row.address==='string'?row.address:'',geometry:null}:null,
  geography:places.length===1&&envelope.geography_available?places[0].geography:null,actions:[]};
}

function failure(){return Object.assign(Error('catalogue_changed'),{code:'catalogue_changed',actions:[{key:'reload_context',available:true}]});}

function validate(page,job,offset){
 if(page.projection_schema_version!==1||page.job_id!==job||!Array.isArray(page.items)||!Number.isInteger(page.total)||page.total<0||!page.coverage||page.coverage.total!==page.total||page.coverage.offset!==offset||page.coverage.limit!==200||page.coverage.returned!==page.items.length||page.coverage.complete!==(offset+200>=page.total)||page.coverage.next_offset!==(offset+200<page.total?offset+200:null))throw failure();
}

function pause(signal){
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason||Error('aborted'));return;}
  const abort=()=>{clearTimeout(timer);reject(signal.reason||Error('aborted'));};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},100);
  signal.addEventListener('abort',abort,{once:true});
 });
}
