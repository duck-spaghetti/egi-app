/** Present authorized site facts; C owns selection/formatting and B owns transport. */
import {createSiteSelector} from './site-selector.js';
import {renderSiteFacts} from './site-facts.js';

/** Mount exact server data without choosing a first site or starting geography. */
export function bootSites(root=document) {
  const host=root.querySelector('[data-preparation-sites]'),data=root.getElementById('preparation-sites-bootstrap');
  if(!host || !data)return null;
  const value=JSON.parse(data.textContent),facts=host.querySelector('[data-site-facts]'),actions=host.querySelector('[data-site-actions]');
  const sites=value.sites.map(site=>({...site,id:site.binding_id}));
  const select=id=>{
    const site=value.sites.find(row=>row.binding_id===id);
    facts.replaceChildren();actions.replaceChildren();
    if(!site)return true;
    facts.innerHTML=renderSiteFacts({common:value.common,site});
    for(const action of site.actions || [])if(action.available && action.key==='geography') {
      const link=document.createElement('a');link.textContent=action.label;link.href=action.href;actions.append(link);
    }
    selector.update({sites,selectedId:id,availability:'ready'});
    return true;
  };
  const selector=createSiteSelector({host:host.querySelector('[data-site-selector]'),onSelect:select});
  selector.update({sites,selectedId:value.selected_binding_id,availability:'ready'});
  if(value.selected_binding_id)select(value.selected_binding_id);
  return selector;
}
if(globalThis.document)bootSites();
