import {bindSheetGestures} from './sheet-gestures.js';
/** Present existing transport content in the shared sheet, retaining request identity on updates. */
export function createTransportSheet({scope,show,hide}) {
 const panel=document.getElementById('sheet-transit'),body=document.getElementById('transit-body'),title=document.getElementById('transit-title');
 const handle=document.getElementById('transit-toggle');
 let current=null;
 function dismiss(notify=true){
  const previous=current;current=null;
  previous?.closed();if(notify)hide();
 }
 const header=panel.querySelector('.sheet-head');
 const hasMoreContent=()=>[body,header].some(node=>node.scrollHeight>node.clientHeight+Math.max(0,node.scrollTop)+1);
 const gestures=bindSheetGestures({panel,handle,body,header,scope,expandOnScroll:()=>window.innerWidth<960,hasMoreContent});
 scope.own(()=>dismiss(false));
 function open(html){
  dismiss(false);const callbacks=new Set();
  const entry={sheet:true,on(event,fn){if(event==='close')callbacks.add(fn);return entry;},
   closed(){for(const fn of callbacks)fn();callbacks.clear();},
   isOpen:()=>current===entry,
   remove(){if(current===entry)dismiss();return entry;},
   setHTML(content){
    if(current!==entry)return entry;
    body.innerHTML=content;
    const heading=body.querySelector('strong');title.textContent=heading?.textContent||'Trasporti';
    if(heading){if(heading.nextSibling?.nodeName==='BR')heading.nextSibling.remove();heading.remove();}
    title.parentNode.querySelector('.transit-heading-meta')?.remove();
    title.parentNode.querySelector('.tl-stop-code')?.remove();
    const kind=body.querySelector('.tl-popup-kind'),lines=body.querySelector('.tl-popup-lines');
    if(kind||lines){
     const meta=document.createElement('div');meta.className='transit-heading-meta';
     if(kind)meta.append(kind);if(lines)meta.append(lines);
     title.parentNode.insertBefore(meta,title);
    }
    const code=body.querySelector('.tl-stop-code');
    if(code)title.parentNode.insertBefore(code,title.nextSibling);
    return entry;
   }};
  entry.setContent=entry.setHTML;current=entry;entry.setHTML(html);gestures.setExpanded(window.innerWidth>=960);body.scrollTop=0;show();return entry;
 }
 return {open,dismiss};
}
