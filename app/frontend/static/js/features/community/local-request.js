/** Add local CSRF/context metadata only to same-origin Community requests. */
const privatePath=path=>path.startsWith('/community')||path.startsWith('/api/queue')||
  path.startsWith('/api/catalogue')||path.startsWith('/api/service')||path.startsWith('/api/source')||
  path.startsWith('/api/community/');
const legacyPath=path=>!path.startsWith('/api/community/') && !path.startsWith('/community/preparazioni') &&
  !path.startsWith('/community/geografia/') && privatePath(path);

let channel=null;
if(globalThis.window)globalThis.window.addEventListener('pagehide',()=>{channel?.close();channel=null;});
/** Share metadata-only warnings with other tabs; this never grants access or locks work. */
export function preparationEvents() {
  if(!globalThis.window || typeof globalThis.BroadcastChannel!=='function')return null;
  try {return channel ||= new globalThis.BroadcastChannel('egi.community.preparation-events.v1');}catch{return null;}
}

/** Reuse the native fetch implementation; never patch global fetch or provider calls. */
export async function localFetch(input,options={}) {
  const location=globalThis.location;
  if(!location?.href || typeof input!=='string' && !(input instanceof URL))return globalThis.fetch(input,options);
  const url=new URL(input,location.href);
  if(url.origin!==location.origin || !privatePath(url.pathname))return globalThis.fetch(input,options);
  const headers=new Headers(options.headers || {}),method=(options.method || 'GET').toUpperCase();
  const root=globalThis.document;
  const preparation=root?.querySelector('[data-preparation]')?.dataset.preparation;
  if(preparation && legacyPath(url.pathname) && !url.searchParams.has('preparation'))url.searchParams.set('preparation',preparation);
  if(!['GET','HEAD'].includes(method)) {
    const token=root?.querySelector('meta[name="egi-local-token"]')?.content;
    if(token)headers.set('X-EGI-Local-Token',token);
  }
  const response=await globalThis.fetch(url.href,{...options,headers});
  if(response.ok && !['GET','HEAD'].includes(method) && response.headers?.get('content-type')?.includes('application/json')) {
    try {
      const receipt=await response.clone().json(),pid=receipt.preparation_id || url.searchParams.get('preparation');
      if(!receipt.report_id && pid && (receipt.receipt || receipt.item_version_id))preparationEvents()?.postMessage({
        preparation_id:pid,revision:receipt.item_version_id || receipt.receipt});
    } catch {/* A warning cannot turn a committed operation into a failed save. */}
  }
  return response;
}


/** Explicitly reconnect the same configured operator without replacing a dirty editor. */
export async function reconnectLocalSession() {
  const response=await globalThis.fetch('/community/preparazioni',{credentials:'same-origin',cache:'no-store'});
  if(!response.ok)throw Error('Sessione non disponibile. La bozza resta aperta.');
  const html=await response.text(),match=html.match(/name="egi-local-token" content="([a-f0-9]{64})"/);
  const meta=globalThis.document?.querySelector('meta[name="egi-local-token"]');
  if(!match || !meta)throw Error('Sessione non disponibile. La bozza resta aperta.');
  meta.content=match[1];
}

/** Preserve the tab's explicit preparation while saving before a full page transition. */
export function bindPreparationNavigation({root=globalThis.document,location=globalThis.location,
  preparation=root?.querySelector('[data-preparation]')?.dataset.preparation,beforeLeave=async()=>true,onError=()=>{}}={}) {
  let navigating=false;
  const click=async event=>{
    const anchor=event.target.closest?.('a[href]');
    if(event.defaultPrevented || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
      !anchor || anchor.target && anchor.target!=='_self' || anchor.hasAttribute('download'))return;
    const target=new URL(anchor.href,location.href),current=new URL(location.href);
    if(target.origin!==current.origin || !(target.pathname.startsWith('/community') || target.pathname==='/map'))return;
    if(preparation && target.pathname.startsWith('/community') && !target.pathname.startsWith('/community/preparazioni') && !target.pathname.startsWith('/community/geografia/') && !target.searchParams.has('preparation'))
      target.searchParams.set('preparation',preparation);
    const targetPreparation=target.pathname.startsWith('/community/preparazioni/')?target.pathname.split('/')[3]:target.pathname.startsWith('/community/geografia/')?target.pathname.split('/')[3]:target.searchParams.get('preparation');
    if(target.pathname.startsWith('/community') && (!targetPreparation || targetPreparation===preparation)){
      for(const key of ['catalogue','return'])if(current.searchParams.has(key)&&!target.searchParams.has(key))target.searchParams.set(key,current.searchParams.get(key));
    }
    const samePage=target.pathname===current.pathname && target.search===current.search;
    if(samePage)return;
    event.preventDefault();
    if(navigating)return;
    navigating=true;
    try {
      if(await beforeLeave(target)) {
        anchor.dispatchEvent(new Event('egi:community-navigation-approved',{bubbles:true}));
        location.assign(target.href);
      }
    } catch(error) {onError(error);}
    finally {navigating=false;}
  };
  root?.addEventListener('click',click);
  return ()=>root?.removeEventListener('click',click);
}
