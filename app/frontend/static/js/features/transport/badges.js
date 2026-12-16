import {escapeHtml} from '../../format.js';
/** One visual vocabulary for transport groups, their line chips and mode palette. */
export const MODES=['metro','rail','tram','bus'];
export const MODE_COLORS={metro:'#c4161c',rail:'#00704A',tram:'#7a4fa0',bus:'#3d4a5c'};
export function modeName(mode){return {metro:'Metro',rail:'Treno',tram:'Tram',bus:'Autobus'}[mode]||'Trasporto';}
export function metroColor(code,color){return {A:'#e87426',B:'#0071bc',B1:'#0071bc',C:'#008c45'}[String(code||'').replace(/^ME/,'').toUpperCase()]||color||'#355c7d';}
// Current rail colors are preview conventions, not verified line branding.
export function lineColor(mode,color){return mode==='metro'?color||'#355c7d':['bus','rail'].includes(mode)?MODE_COLORS[mode]:color||MODE_COLORS[mode];}

/** Small monochrome pictograms share one stroke vocabulary; Metro keeps its familiar M. */
const MODE_ICONS={
 rail:'<rect x="5" y="2" width="14" height="16" rx="4"/><path d="M5 10h14M9 2v8M15 2v8M8 18l-3 4m11-4 3 4M7 21h10"/><circle cx="9" cy="14" r=".8"/><circle cx="15" cy="14" r=".8"/>',
 tram:'<path d="m9 3 3-2 3 2-3 3-3-3ZM12 6v1M5 21h14M8 18l-2 4m10-4 2 4"/><rect x="5" y="7" width="14" height="11" rx="2"/><path d="M5 13h14M12 7v6"/><circle cx="8" cy="16" r=".6"/><circle cx="16" cy="16" r=".6"/>',
 bus:'<rect x="4" y="3" width="16" height="16" rx="3"/><path d="M4 12h16M8 6h8M7 19v3m10-3v3M2 8v4m20-4v4"/><circle cx="8" cy="16" r=".8"/><circle cx="16" cy="16" r=".8"/>'
};
function modeIcon(mode){
 return mode==='metro'?'M':`<svg class="transport-mode-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MODE_ICONS[mode]||MODE_ICONS.bus}</svg>`;
}

/** A line keeps its source identity when interactive; enclosing buttons use display-only chips. */
export function lineTag(row,{interactive=false}={}){
 const code=String(row.display_code||row.code||'');if(!code)return '';
 const color=row.mode==='metro'?metroColor(code,row.color):lineColor(row.mode,row.color);
 const label=modeName(row.mode)+' '+code;
 const attributes=interactive&&row.route_id?` data-focus-route="${escapeHtml(row.route_id)}" aria-label="Mostra ${escapeHtml(label)} sulla mappa"`:'';
 const tag=attributes?'button':'span';
 return `<${tag}${tag==='button'?' type="button"':''} class="line-code transport-line${row.mode==='metro'?' own-line-color':''}" style="--line-color:${escapeHtml(color||MODE_COLORS.bus)}"${attributes} title="${escapeHtml(label)}"><span class="transport-line-label">${escapeHtml(code)}</span></${tag}>`;
}

/** A mode and separate lines; busy groups disclose all lines without choosing a subset. */
export function transportGroup(mode,rows=[],options={}){
 const seen=new Set(),lines=rows.filter(row=>{const code=String(row.display_code||row.code||'');const key=row.route_id||code;if(!code||seen.has(key))return false;seen.add(key);return true;});
 const label=modeName(mode),expanded=options.expanded!==false;
 const name=[label,...lines.map(row=>row.display_code||row.code)].join(' '),busy=lines.length>3&&options.collapse!==false;
 const chips=lines.map(row=>lineTag({...row,mode},options)).join('');
 const content=!lines.length?'':busy?`<span class="transport-lines-disclosure"><button type="button" class="transport-lines-toggle" aria-expanded="false">${lines.length} linee</button><span class="transport-line-items tl-codes" hidden>${chips}</span></span>`:`<span class="transport-line-items tl-codes">${chips}</span>`;
 return `<span class="transport-group line-chip ${mode}" style="--mode-color:${MODE_COLORS[mode]||MODE_COLORS.bus}" title="${escapeHtml(busy?label+' · '+lines.length+' linee':name)}" role="group" aria-label="${escapeHtml(busy?label+' · '+lines.length+' linee':name)}"><span class="transport-mode line-mode" aria-hidden="true">${expanded?(mode==='metro'?'Metro':modeIcon(mode)+`<span class="transport-mode-name">${mode==='bus'?'Bus':label}</span>`):modeIcon(mode)}</span>${content}</span>`;
}
export function transportGroups(rows,options={}){return MODES.filter(mode=>rows.some(row=>row.mode===mode)).map(mode=>transportGroup(mode,rows.filter(row=>row.mode===mode),options)).join('');}

/** Delegated controls survive card/list refreshes and leave route selection untouched. */
export function bindTransportGroups(scope){
 document.addEventListener('click',event=>{
  const button=event.target.closest('.transport-lines-toggle');if(!button)return;
  const open=button.getAttribute('aria-expanded')!=='true';
  button.setAttribute('aria-expanded',String(open));button.nextElementSibling.hidden=!open;
 },{signal:scope.signal});
}
