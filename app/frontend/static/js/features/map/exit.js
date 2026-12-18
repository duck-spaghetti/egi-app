/** Keep the current Map intact while explicitly opening outgoing web links. */
export function bindMapExits({root,location,prepare=async href=>href,confirm=message=>globalThis.confirm(message),open=()=>globalThis.open('about:blank','_blank'),notify=()=>{}}){
 const abort=new AbortController();let pending=false;
 const message='Vuoi uscire dalla mappa e aprire il collegamento in una nuova scheda? La mappa e i filtri resteranno aperti qui.';
 async function leave(event){
  const link=event.target?.closest?.('a[href]');
  if(!link||event.defaultPrevented||!['click','auxclick'].includes(event.type)||event.button!==(event.type==='auxclick'?1:0)||link.hasAttribute('download'))return;
  let target;try{target=new URL(link.href,location.href);}catch{return;}
  if(!['http:','https:'].includes(target.protocol)||target.origin===location.origin&&target.pathname==='/map')return;
  event.preventDefault();event.stopImmediatePropagation();
  if(pending)return;
  if(!confirm(message))return;
  let popup;
  try{
   popup=open();
   if(!popup){notify('Il browser ha bloccato la nuova scheda. Consenti le finestre popup per questo sito e riprova. La mappa è rimasta aperta.');return;}
   popup.opener=null;
   const policy=popup.document.createElement('meta');policy.name='referrer';policy.content='no-referrer';popup.document.head.append(policy);
   pending=true;
   const href=await prepare(target.href,link);
   if(popup.closed){notify('La nuova scheda è stata chiusa. La mappa è rimasta invariata.');return;}
   const destination=new URL(href,location.href);
   if(!['http:','https:'].includes(destination.protocol))throw Error('invalid_exit');
   const outgoing=popup.document.createElement('a');outgoing.href=destination.href;outgoing.target='_self';outgoing.rel='noopener noreferrer';outgoing.referrerPolicy='no-referrer';
   popup.document.body.append(outgoing);outgoing.click();
  }catch{
   popup?.close?.();notify('Impossibile aprire il collegamento. La mappa e i filtri sono rimasti invariati. Riprova.');
  }finally{pending=false;}
 }
 root?.addEventListener('click',leave,{capture:true,signal:abort.signal});
 root?.addEventListener('auxclick',leave,{capture:true,signal:abort.signal});
 return ()=>abort.abort();
}
