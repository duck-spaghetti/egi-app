/** Own one preparation per browser tab; persisted state is only its preferred ID. */
const preferenceKey='egi.community.preparation.v1';
const identifier=value=>typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

/** Coordinate verified loads, save-before-switch and request leases without a global lock. */
export function createPreparationContext({load,save,reconcile,onState=()=>{},onClear=()=>{},onExternal=()=>{},storage=null,channel=null}) {
  let current=null,phase='closed',dirty=false,generation=0,controller=null,disposed=false;
  const snapshot=()=>({current,phase,dirty,generation});
  const notify=()=>onState(snapshot());
  const remember=id=>{try{storage?.setItem(preferenceKey,id);}catch{/* Browser preferences are optional. */}};
  const preferred=()=>{try{return storage?.getItem(preferenceKey);}catch{return null;}};
  const fail=code=>Object.assign(new Error(code),{code});
  const check=()=>{if(disposed)throw fail('context_disposed');};

  /** Preserve the current editor until its exact save or receipt reconciliation succeeds. */
  async function switchTo(id) {
    check();
    if(!identifier(id))throw fail('invalid_preparation');
    id=id.toLowerCase();
    if(phase==='saving')throw fail('context_busy');
    if(current?.preparation_id===id && phase==='open')return current;
    const turn=++generation;
    controller?.abort();
    controller=new AbortController();
    try {
      if(current && dirty) {
        phase='saving';notify();
        let result=await save(current);
        if(result?.uncertain)result=await reconcile(current,result.receipt);
        if(result?.committed!==true)throw fail('save_unconfirmed');
        if(disposed)throw fail('context_disposed');
        dirty=false;
      }
      phase='switching';notify();
      const descriptor=await load(id,{signal:controller.signal,generation:turn});
      if(disposed || turn!==generation)return null;
      if(descriptor?.preparation_id!==id)throw fail('context_identity_mismatch');
      current=Object.freeze({...descriptor});
      phase='open';
      remember(id);
      onClear(current);
      notify();
      return current;
    } catch(error) {
      if(disposed || turn!==generation)return null;
      phase=current?'open':'error';notify();
      throw error;
    }
  }

  /** Choose explicit URL first, then a verified preference, then the configured default. */
  async function open({explicit=null,defaultId}) {
    check();
    if(explicit!==null)return switchTo(explicit);
    const preference=preferred();
    if(identifier(preference)) {
      try{return await switchTo(preference);}catch(error) {
        // Only a missing/invalid saved preference permits the configured default.
        if(!['preparation_not_found','invalid_preparation'].includes(error.code))throw error;
      }
    }
    return switchTo(defaultId);
  }

  /** Capture the current tab/generation; late responses cannot mutate another context. */
  function lease() {
    check();
    const turn=generation,id=current?.preparation_id;
    return {preparation_id:id,generation:turn,accepts:()=>!disposed && phase==='open' &&
      current?.preparation_id===id && generation===turn};
  }

  /** Cross-tab messages are warnings only, never authority or an automatic switch. */
  function changed(event) {
    const message=event.data;
    if(!disposed && current && message?.preparation_id===current.preparation_id &&
      message.revision!==current.metadata_revision)onExternal({preparation_id:current.preparation_id});
  }
  channel?.addEventListener('message',changed);

  return {
    open,switchTo,lease,snapshot,
    markDirty(value=true){check();if(phase!=='open')throw fail('context_busy');dirty=!!value;notify();},
    announce(revision){check();if(current)channel?.postMessage({preparation_id:current.preparation_id,revision});},
    dispose(){disposed=true;generation++;controller?.abort();channel?.removeEventListener('message',changed);phase='closed';}
  };
}
