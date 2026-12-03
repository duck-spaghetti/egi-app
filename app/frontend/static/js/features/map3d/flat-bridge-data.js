/** Strict optional flat-bridges-v1 validation; immutable checked reads remain shared. */
import {validFrame,bounds,finite,positive,hash,requireValid,MAX_GPU,MAX_DECODED,MAX_COMPRESSED} from './bridge-data.js';
export const FLAT_MODEL='flat-bridges-v1';
export function validateFlatIndex(value,version){
 requireValid(value?.format===1&&value.model===FLAT_MODEL&&value.dataset===version&&hash(value.meshRevision),'Unsupported flat bridge index');
 const frame=value.frame;
 requireValid(validFrame(frame),'Unsupported flat bridge frame');
 requireValid(value.inputs&&typeof value.inputs==='object'&&!Array.isArray(value.inputs)&&Object.keys(value.inputs).length&&Object.values(value.inputs).every(v=>typeof v?.capture==='string'&&hash(v.sha256)),'Invalid flat bridge provenance');
 requireValid(positive(value.bridgeCount)&&Array.isArray(value.chunks)&&value.chunks.length>0&&value.chunks.length<=4096,'Invalid flat bridge coverage');
 const chunks=new Set(),bridges=new Set();
 for(const c of value.chunks){
  requireValid(typeof c.id==='string'&&/^\d+-\d+-\d+$/.test(c.id)&&!chunks.has(c.id)&&hash(c.sha256)&&c.url===`${c.id}-${c.sha256.slice(0,16)}.json.gz`&&bounds(c.bounds),'Invalid flat bridge chunk');
  requireValid(positive(c.bytes)&&c.bytes<=MAX_DECODED&&positive(c.gzipBytes)&&c.gzipBytes<=MAX_COMPRESSED&&Array.isArray(c.bridges)&&c.bridges.length>0,'Oversized/empty flat chunk');
  chunks.add(c.id);
  for(const id of c.bridges){requireValid(typeof id==='string'&&/^[0-9a-f]{16}$/.test(id)&&!bridges.has(id),'Duplicate flat bridge');bridges.add(id);}
 }
 requireValid(bridges.size===value.bridgeCount,'Incomplete flat bridge coverage');
 return value;
}
export function validateFlatChunk(value,chunk,index){
 requireValid(value?.format===index.format&&value.model===index.model&&value.dataset===index.dataset&&JSON.stringify(value.frame)===JSON.stringify(index.frame),'Mixed flat bridge revisions');
 requireValid(Array.isArray(value.bridges)&&JSON.stringify(value.bridges.map(b=>b.id))===JSON.stringify(chunk.bridges),'Incomplete flat chunk coverage');
 let bytes=0;
 for(const b of value.bridges){
  const a=b.values,indices=b.indices;
  requireValid(positive(b.layer)&&typeof b.wet==='boolean'&&['highway','major_road','minor_road','path','rail'].includes(b.kind)&&b.deckHeight===0&&b.depthMethod==='illustrative-six-metres','Invalid flat geometry policy');
  requireValid(Array.isArray(b.sourceWayIds)&&b.sourceWayIds.length>0&&b.sourceWayIds.every(positive),'Missing flat bridge provenance');
  requireValid(bounds(b.bounds)&&b.bounds[0]>=chunk.bounds[0]&&b.bounds[1]>=chunk.bounds[1]&&b.bounds[2]<=chunk.bounds[2]&&b.bounds[3]<=chunk.bounds[3],'Clipped flat bridge bounds');
  requireValid(Array.isArray(a)&&a.length>0&&a.length%7===0&&a.every(finite)&&Array.isArray(indices)&&indices.length>0&&indices.length%3===0&&indices.every(i=>Number.isSafeInteger(i)&&i>=0&&i<a.length/7),'Invalid flat bridge buffers');
  const [lon,lat]=index.frame.origin,[kx,ky]=index.frame.scale;
  for(let i=0;i<a.length;i+=7){
   const x=lon+a[i]/kx,y=lat+a[i+1]/ky;
   requireValid(a[i+2]>=-6.001&&a[i+2]<=0&&a.slice(i+3,i+7).every(c=>c>=0&&c<=1)&&x>=b.bounds[0]&&x<=b.bounds[2]&&y>=b.bounds[1]&&y<=b.bounds[3],'Invalid flat coordinate/colour/alpha');
  }
  requireValid(Array.isArray(b.groups)&&JSON.stringify(b.groups.map(g=>g.name))===JSON.stringify(['shadow','shadow','shadow','piers','edge','curb','deck']),'Incomplete flat draw passes');
  let end=0;
  for(const g of b.groups){
   requireValid(Number.isSafeInteger(g.first)&&g.first===end&&Number.isSafeInteger(g.count)&&g.count>=0&&g.count%3===0,'Invalid flat draw range');end+=g.count;
   requireValid(end<=indices.length,'Flat draw range exceeds buffer');
   if(['shadow','curb','deck'].includes(g.name))for(let j=g.first;j<end;j++)requireValid(a[indices[j]*7+2]===0,'Flat deck/shadow is elevated');
  }
  requireValid(end===indices.length&&b.groups.at(-1).count>0,'Incomplete flat deck coverage');
  for(const [name,min] of [['line',2],['footprint',4]])requireValid(Array.isArray(b[name])&&b[name].length>=min&&b[name].every(p=>Array.isArray(p)&&p.length===2&&p.every(finite)&&p[0]>=-180&&p[0]<=180&&p[1]>=-85&&p[1]<=85),'Invalid flat plan geometry');
  bytes+=a.length*4+indices.length*4;
 }
 requireValid(bytes<=MAX_GPU,'Oversized flat bridge GPU buffers');return bytes;
}
