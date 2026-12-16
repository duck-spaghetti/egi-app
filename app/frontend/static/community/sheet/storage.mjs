/** Browser-local preparation documents, non-destructive legacy copying and ordered commits. */
export const DATABASE='egi-community-preparations-v1';
export const DOCUMENTS='documents';
const legacyKey=key=>/^egi-community-ai-connected-(?:v1|organizations-v1)(?:-qa(?:-.*)?)?$/.test(key);

/** Keep errors actionable without including preparation contents in messages. */
export function storageError(error){
  if(error?.name==='PreparationDeletedError')return 'Questa preparazione è stata eliminata. Torna all’elenco per iniziarne una nuova.';
  if(error?.name==='QuotaExceededError')return 'Spazio del browser esaurito. Esporta la preparazione per conservarla.';
  if(['SecurityError','NotAllowedError'].includes(error?.name))return 'Accesso al salvataggio negato dal browser. Esporta la preparazione per conservarla.';
  if(error?.name==='SyntaxError'||error?.name==='DataCloneError')return 'Dati locali non leggibili o non serializzabili. Esporta la preparazione per conservarla.';
  if(error?.name==='BlockedError')return 'Salvataggio bloccato da un’altra scheda. Chiudila e ricarica; il lavoro attuale è esportabile.';
  return 'Scrittura o lettura locale non riuscita. Esporta la preparazione per conservarla.';
}

/** Own the prototype's database; legacy strings remain untouched, including malformed JSON. */
export function createPreparationStorage({factory=globalThis.indexedDB,legacy=()=>globalThis.localStorage}={}){
  let opening,tail=Promise.resolve();
  function open(){
    if(!factory)return Promise.reject(new DOMException('IndexedDB unavailable','SecurityError'));
    if(!opening)opening=new Promise((resolve,reject)=>{
      const request=factory.open(DATABASE,1);let failed=false;
      request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(DOCUMENTS))request.result.createObjectStore(DOCUMENTS);};
      request.onblocked=()=>{failed=true;reject(new DOMException('Database blocked','BlockedError'));};
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result;if(failed){db.close();return;}
        db.onversionchange=()=>{db.close();opening=undefined;};resolve(db);
      };
    }).catch(error=>{opening=undefined;throw error;});
    return opening;
  }
  async function transaction(mode,run){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(DOCUMENTS,mode);let result;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error||new DOMException('Transaction aborted','AbortError'));
      const fail=error=>{tx.abort();reject(error);};
      try{run(tx.objectStore(DOCUMENTS),value=>{result=value;},fail);}
      catch(error){tx.abort();reject(error);}
    });
  }
  /** Copy every legacy namespace once, never replacing a newer IndexedDB document. */
  async function migrate(){
    const source=legacy(),entries=[];
    for(let i=0;i<source.length;i++){
      const key=source.key(i);if(legacyKey(key))entries.push([key,source.getItem(key)]);
    }
    const copied=new Map();
    await transaction('readwrite',store=>{
      for(const [key,value] of entries)store.get(key).onsuccess=event=>{
        if(event.target.result===undefined)store.get('deleted:'+key.replace('organizations-v1','v1')).onsuccess=marker=>{if(!marker.target.result){store.put(value,key);copied.set(key,value);}};
      };
    });
    // Read back copied strings before allowing the app to edit a restored preparation.
    await transaction('readonly',store=>{
      for(const [key,value] of copied)store.get(key).onsuccess=event=>{
        if(event.target.result!==value)store.transaction.abort();
      };
    });
    return entries.length;
  }
  /** Read preparation and registry together after legacy copying has committed. */
  async function load(key,registryKey){
    await migrate();
    const values=await transaction('readonly',(store,done,fail)=>{
      const values={};
      store.get('deleted:'+key).onsuccess=event=>{if(event.target.result)fail(new DOMException('Preparation deleted','PreparationDeletedError'));};
      for(const [name,id] of [['preparation',key],['organizations',registryKey]])store.get(id).onsuccess=event=>{
        try{values[name]=event.target.result===undefined?null:JSON.parse(event.target.result);done(values);}
        catch(error){fail(error);}
      };
    });
    return values;
  }
  /** Snapshot at invocation and serialize commits; preparation and registry are atomic. */
  function save(key,registryKey,state){
    let preparation,organizations;
    try{preparation=JSON.stringify(state);organizations=JSON.stringify(state.organizations);}
    catch{return Promise.reject(new DOMException('Preparation cannot be serialized','DataCloneError'));}
    const saved=tail.catch(()=>{}).then(()=>transaction('readwrite',(store,done,fail)=>{
      store.get('deleted:'+key).onsuccess=event=>{if(event.target.result){fail(new DOMException('Preparation deleted','PreparationDeletedError'));return;}store.put(preparation,key);store.put(organizations,registryKey);};
    }));
    tail=saved;return saved;
  }
  return {load,save};
}
