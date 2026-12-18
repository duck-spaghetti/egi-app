/** Restore only verified tab preferences; content stays in the server and current editor. */
import {createPreparationContext} from './preparation-context.js';
import {localFetch,bindPreparationNavigation,preparationEvents} from './local-request.js';
let editor=null;

/** Bind a page's real dirty/save lifecycle without duplicating its writer or pending receipt. */
export function registerContextEditor(value) {
  const previous=editor;editor=value;
  return ()=>{if(editor===value)editor=previous;};
}

/** An exclusive recovery mode starts only after the current editor is clean. */
export function hasPendingContextEdits() {return Boolean(editor?.dirty());}

/** Bootstrap context links after server rendering and warn without overwriting dirty work. */
export async function bootPreparationContext(root=globalThis.document,location=globalThis.location) {
  const node=root?.querySelector('[data-preparation]'),id=node?.dataset.preparation;
  if(!id)return null;
  const archived=node.dataset.preparationState==='archived',pathExplicit=location.pathname.startsWith('/community/preparazioni/') || location.pathname.startsWith('/community/geografia/');
  const explicit=pathExplicit || new URL(location.href).searchParams.has('preparation');
  const channel=preparationEvents();
  const storage={getItem:key=>globalThis.sessionStorage.getItem(key),setItem:(key,value)=>globalThis.sessionStorage.setItem(key,value)};
  const context=createPreparationContext({storage,channel,
    load:async selected=>{
      const response=await localFetch('/api/community/preparazioni/'+encodeURIComponent(selected));
      const value=await response.json();
      if(!response.ok)throw Object.assign(Error(),{code:value.error || 'context_unavailable'});
      if(value.state!=='working')throw Object.assign(Error(),{code:'invalid_preparation'});
      return value;
    },
    onExternal:()=>{
      const message=root.getElementById('community-context-warning');
      if(message){message.hidden=false;message.textContent='Questa preparazione è cambiata in un’altra scheda. Ricarica dopo aver salvato il lavoro corrente.';}
    }});
  const dispose=bindPreparationNavigation({root,location,preparation:id,
    beforeLeave:async()=>!editor?.dirty() || await editor.save(),
    onError:()=>{
      const message=root.getElementById('community-context-warning');
      if(message){message.hidden=false;message.textContent='Salvataggio non confermato. La bozza e la preparazione corrente restano aperte.';}
    }});
  if(!archived) {
    root.documentElement.dataset.preparationPending='true';
    try {
      const selected=await context.open({explicit:explicit?id:null,defaultId:id});
      if(selected && selected.preparation_id!==id) {
        const target=new URL(location.href);target.searchParams.set('preparation',selected.preparation_id);
        location.replace(target.href);return context;
      }
      delete root.documentElement.dataset.preparationPending;
    } catch {
      const message=root.getElementById('community-context-error');
      if(message)message.hidden=false;
      // Keep old/default content hidden: unavailable preference is not an empty context.
    }
  }
  globalThis.window?.addEventListener('pagehide',()=>{dispose();context.dispose();},{once:true});
  globalThis.window?.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
  return context;
}

if(globalThis.window && globalThis.document)bootPreparationContext().catch(()=>{});
