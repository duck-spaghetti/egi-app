/** Daytime street presentation; physical widths come from the versioned metric provider.
 * Fallback strokes keep older datasets usable; detailed geometry supplies the rounded
 * sidewalk corners that stroke casing alone cannot reproduce. Ground-only paint stays
 * below raised geometry. Cycling surfaces remain owned by the existing layer toggle.
 */
export const STREET_SOURCE='road-details';
export const CYCLE_SURFACES=['cycle-edge','cycle-surface'];
export const STREET_COLORS={asphalt:'#929a9e',sidewalk:'#fffefa',cycle:'#b56755',natural:'#b9a17c'};
const outline={"line-cap":"round","line-join":"round"};

/** White sidewalk ribbon under every asphalt stroke, with global pass ordering at intersections. */
export function fallbackStreets(source,detailed){
 const roadFilter=['in',['get','kind'],['literal',['minor_road','major_road','highway']]];
 const surface=['all',roadFilter,['!', ['to-boolean',['get','is_bridge']]],['!', ['to-boolean',['get','is_tunnel']]]];
 const result=[];
 for(const [suffix,color,extra]of [['sidewalk',STREET_COLORS.sidewalk,7],['asphalt',STREET_COLORS.asphalt,0]]){
  const width=['interpolate',['exponential',1.6],['zoom'],12,
   ['match',['get','kind'],'minor_road',.8+extra*.12,1.5+extra*.12],18,
   ['match',['get','kind'],'minor_road',18+extra,'major_road',27+extra,35+extra]];
  result.push({id:'street-'+suffix,type:'line',source,'source-layer':'roads',minzoom:11,
   ...(detailed?{maxzoom:16}:{}),filter:surface,layout:outline,paint:{'line-color':color,'line-width':width}});
 }
 return result;
}

/** Optional metric surfaces/paint are never requested from an older dataset lacking the file. */
export function detailedStreets(base,descriptor){
 if(!descriptor)return {sources:{},layers:[],labels:[]};
 const source=STREET_SOURCE, common={source,minzoom:16};
 const fill=(id,layer,color,extra={})=>({id,type:'fill',...common,'source-layer':layer,paint:{'fill-color':color},...extra});
 return {sources:{[source]:{type:'vector',url:`pmtiles://${base}/${descriptor.url}`}},layers:[
  fill('street-sidewalk-surface','sidewalk',STREET_COLORS.sidewalk),
  fill('street-asphalt-surface','asphalt',STREET_COLORS.asphalt),
  {id:'street-edge-paint',type:'line',...common,'source-layer':'edges',minzoom:16,
   paint:{'line-color':'#fff','line-width':.6,'line-opacity':['interpolate',['linear'],['zoom'],16,0,18,.8]}},
  fill('street-islands','islands',STREET_COLORS.sidewalk),
  {id:'street-island-edge',type:'line',...common,'source-layer':'islands',paint:{'line-color':'#d7d4cb','line-width':.8}},
  fill('street-paint','paint','#ffffff',{minzoom:16,paint:{'fill-color':'#fff','fill-opacity':['interpolate',['linear'],['zoom'],16,0,18,1]}}),
  {id:'cycle-edge',type:'line',...common,'source-layer':'cycles',layout:{visibility:'none',...outline},
   paint:{'line-color':'#fff','line-width':1.4}},
  fill('cycle-surface','cycles',['case',['==',['get','natural'],1],STREET_COLORS.natural,STREET_COLORS.cycle],{layout:{visibility:'none'}}),
 ],labels:[{
  id:'street-stop-word',type:'symbol',source,'source-layer':'stop-labels',minzoom:16,
  layout:{'text-field':'STOP','text-font':['Noto Sans Medium'],'text-pitch-alignment':'map','text-rotation-alignment':'map',
   'text-rotate':['get','bearing'],'text-allow-overlap':true,'text-padding':2,
   'text-size':['interpolate',['exponential',2],['zoom'],16,['*',['get','w'],.45],18,['*',['get','w'],1.8],20,['*',['get','w'],7.2]]},
  paint:{'text-color':'#fff','text-opacity':['interpolate',['linear'],['zoom'],16,0,18,1]},
 },{
  id:'street-name',type:'symbol',source,'source-layer':'roads',minzoom:17.3,filter:['all',['!=',['get','name'],''],['in',['get','rid'],['literal',[]]]],
  layout:{'symbol-placement':'line','symbol-spacing':450,'text-field':['upcase',['get','name']],
   'text-font':['Noto Sans Medium'],'text-letter-spacing':.06,'text-pitch-alignment':'map','text-rotation-alignment':'map',
   'text-max-angle':25,'text-padding':3,
   // One top-level zoom expression; labels share the source carriageway width in metres.
   'text-size':['interpolate',['exponential',2],['zoom'],16,['*',['get','w'],.85],18,['*',['get','w'],3.4],20,['*',['get','w'],13.6]]},
  paint:{'text-color':'#fff','text-halo-color':STREET_COLORS.asphalt,'text-halo-width':.4},
 }]};
}
