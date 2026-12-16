/** Bounded session history for committed local worksheet data, independent of navigation and drafts. */
const dataKeys=['contractWorksheet','filename','headers','rows','deletedRows','source','context','title','created','mapping','mappingDraft','mapped','coordinateMapping','extraFields','expandedColumns','worksheetReady','organizations','organizationSuggestions','pairs','scanned','extracted','normalized','enriched','operations','log'];
const layoutKeys=['columnOrder','columnLabels','hiddenColumns','deletedColumns','deletedSourceKeys','columnGroups'];
export function createWorksheetHistory(state){
  const historyValue=key=>key==='contractWorksheet'?{...state()[key],sheetUI:Object.fromEntries(layoutKeys.filter(name=>Object.hasOwn(state()[key].sheetUI||{},name)).map(name=>[name,state()[key].sheetUI[name]]))}:state()[key];
  const capture=()=>JSON.stringify({data:Object.fromEntries(dataKeys.filter(key=>Object.hasOwn(state(),key)).map(key=>[key,historyValue(key)])),layout:Object.fromEntries(layoutKeys.filter(key=>Object.hasOwn(state().sheetUI||{},key)).map(key=>[key,state().sheetUI[key]]))});
  let current=capture(),past=[],future=[],group='',lastTime=0;
  function trim(){while(past.length>30||past.length>1&&past.reduce((total,item)=>total+item.length,0)>16000000)past.shift();}
  function observe(){
    const next=capture();if(next===current)return;
    const input=document.activeElement,typing=input?.matches('input:not([type=checkbox]),textarea'),key=typing?(input.id||input.getAttribute('data-source')||''):'',now=Date.now();
    if(!key||key!==group||now-lastTime>800){past.push(current);trim();}
    current=next;future=[];group=key;lastTime=now;
  }
  function restore(text){
    const target=state(),snapshot=JSON.parse(text),contractUI=target.contractWorksheet?.sheetUI;for(const key of dataKeys){delete target[key];if(Object.hasOwn(snapshot.data,key))target[key]=snapshot.data[key];}
    if(target.contractWorksheet){const saved=target.contractWorksheet.sheetUI;target.contractWorksheet.sheetUI={...contractUI,selection:[]};for(const key of layoutKeys){delete target.contractWorksheet.sheetUI[key];if(Object.hasOwn(saved,key))target.contractWorksheet.sheetUI[key]=saved[key];}}
    target.sheetUI??={};for(const key of layoutKeys){delete target.sheetUI[key];if(Object.hasOwn(snapshot.layout,key))target.sheetUI[key]=snapshot.layout[key];}
    // Dialog drafts and stale cell coordinates do not travel with committed data.
    delete target.commonPreview;target.pendingOperation=null;target.sheetUI.selection=[];delete target.sheetUI.expandedCell;
    current=text;group='';lastTime=0;
  }
  function move(direction){observe();const from=direction==='undo'?past:future,to=direction==='undo'?future:past;if(!from.length)return false;to.push(current);restore(from.pop());trim();return true;}
  return {observe,undo:()=>move('undo'),redo:()=>move('redo'),canUndo:()=>past.length>0,canRedo:()=>future.length>0};
}
