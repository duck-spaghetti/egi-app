/** Keep result-space controls independent from search and selection state. */
export function bindListBrowse({scope,translate}){
 const list=document.getElementById('list-view'),header=list.querySelector('.list-header'),toggle=document.getElementById('browse-collapse'),top=document.getElementById('list-back-top');
 let collapsed=false;
 function labels(){toggle.textContent=translate(collapsed?'map.browse.show':'map.browse.hide',{},collapsed?'Mostra filtri':'Nascondi filtri');top.textContent=translate('map.browse.top',{},'Torna su');}
 function scroll(){top.hidden=list.scrollTop<Math.max(1,list.clientHeight);}
 toggle.addEventListener('click',()=>{collapsed=!collapsed;header.dataset.collapsed=String(collapsed);toggle.setAttribute('aria-expanded',String(!collapsed));labels();scroll();},{signal:scope.signal});
 list.addEventListener('scroll',scroll,{passive:true,signal:scope.signal});
 window.addEventListener('resize',scroll,{signal:scope.signal});
 if(globalThis.ResizeObserver){const observer=new ResizeObserver(scroll);observer.observe(list);scope.own(()=>observer.disconnect());}
 top.addEventListener('click',()=>{list.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});document.getElementById('list-title').focus({preventScroll:true});},{signal:scope.signal});
 labels();return {translate:labels};
}
