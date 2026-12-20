/** Shared fixed camera choices; the product exposes no angle adjustment. */
export const TILT=55,ROTATE_STEP=30;

/** Distance to the actual viewport center in CSS pixels, for either engine. */
export function screenDistanceFromCenter(map,position){
 if(!map||!position)return null;
 const container=map.getContainer?.(),size=map.getSize?.()||{x:container?.clientWidth,y:container?.clientHeight};
 const point=map.latLngToContainerPoint?map.latLngToContainerPoint([position.lat,position.lng]):map.project?.([position.lng,position.lat]);
 if(!point||![point.x,point.y,size.x,size.y].every(Number.isFinite)||size.x<=0||size.y<=0)return null;
 return Math.hypot(point.x-size.x/2,point.y-size.y/2);
}
