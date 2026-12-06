/** Device-local walking preference and distance-to-time conversion. */
export const DEFAULT_PACE=4;
export const WALKING_PACES=Object.freeze([2,3,4,6,8]);
const KEY='egi-walking-pace';

export function normalizePace(value) {
 const pace=Number(value);
 return WALKING_PACES.includes(pace) ? pace : DEFAULT_PACE;
}

export function readPace(storage) {
 try{return normalizePace(storage?.getItem(KEY));}
 catch(error){return DEFAULT_PACE;}
}

export function writePace(storage,pace) {
 try{storage?.setItem(KEY,String(normalizePace(pace)));}
 catch(error){/* The current map still uses the selected pace. */}
}

export function walkingMinutes(metres,pace=DEFAULT_PACE,round=Math.round) {
 return Math.max(1,round(metres*60/(1000*normalizePace(pace))));
}
