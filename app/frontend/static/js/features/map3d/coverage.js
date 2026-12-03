/** Keep the whole pitched/rotated ground viewport inside retained cartography. */
const y=lat=>(1-Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))/Math.PI)/2;
const lat=y=>Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI;
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));

/** Return a Mercator-correct camera correction, or null when every edge is covered. */
export function coverageCorrection(bounds,view,center,zoom) {
 const [[w,s],[e,n]]=bounds,[[vw,vs],[ve,vn]]=view;
 if(vw>=w-1e-8&&ve<=e+1e-8&&vs>=s-1e-8&&vn<=n+1e-8)return null;
 const north=y(n),south=y(s),top=y(vn),bottom=y(vs),cy=y(center.lat);
 const ratio=Math.max(1,(ve-vw)/(e-w),(bottom-top)/(south-north))*1.00001;
 const scale=1/ratio;
 const lng=clamp(center.lng,w+(center.lng-vw)*scale,e-(ve-center.lng)*scale);
 const mercator=clamp(cy,north+(cy-top)*scale,south-(bottom-cy)*scale);
 return {center:[lng,lat(mercator)],zoom:zoom+Math.log2(ratio)};
}

/** Constrain synchronously before rendering, including user gestures and programmatic focus. */
export function constrainCoverage(map,bounds) {
 if(!map.getBounds)return ()=>{};
 let correcting=false;
 const constrain=()=>{
  if(correcting)return;
  correcting=true;
  try {
   // Native maxBounds also constrains an unpitched viewport; remeasure after it runs.
   for(let attempt=0;attempt<8;attempt++){
    const correction=coverageCorrection(bounds,map.getBounds().toArray(),map.getCenter(),map.getZoom());
    if(!correction)break;
    map.jumpTo(correction);
   }
  } finally {correcting=false;}
 };
 map.on('move',constrain);map.on('resize',constrain);constrain();
 return ()=>{map.off('move',constrain);map.off('resize',constrain);};
}
