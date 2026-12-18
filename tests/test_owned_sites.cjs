/** Explicit binding clones retain identities without multiplying logical service rows. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {matchingLiveSites,liveSiteFacetValues,hasMatchingPoint}=await env.load('features/services/site-filters.js');const {createSites}=await env.load('features/map/sites.js');
 const context={canonical:true,localCatalogue:{schema_version:1,protocol:'context.v1',selected:'trial/p',context_key:'trial/p',mode:'trial',access_scope:'local'}};
 const site=(id,binding,geometry={type:'Point',coordinates:[12.5,41.9]})=>({id,site_id:id,binding_id:binding,site_namespace:'canonical',geometry,address:'Via test',geography:{state:geometry?'to_verify':'missing',valid:false}});
 const a={id:'a',raw:{places:[site('shared','a1'),site('school','a2',null)]}};
 const b={id:'b',raw:{places:[site('shared','b1')]}};
 const privateSite={id:'c',raw:{places:[{...site('shared','c1'),site_namespace:'item/c'}]}};
 const pois=[a,b,privateSite];const sites=createSites({context,snapshot:()=>({pois})});
 const groups=sites.groups(pois);assert.equal(groups.length,2);assert.equal(pois.length,3);assert.equal(a.raw.places.length,2);
 const shared=groups.find(items=>items.length===2);assert.equal(JSON.stringify(shared.map(poi=>poi.id).sort()),JSON.stringify(['a','b']));
 assert.equal(JSON.stringify(shared.flatMap(poi=>poi.associations).map(row=>row.binding_id).sort()),JSON.stringify(['a1','b1']));
 assert(shared.every(poi=>poi.site_id==='shared'));assert.equal(sites.siblings(shared[0]).length,2);
 assert.equal(sites.key(a),null,'No first binding chosen for the logical item');
 assert.notEqual(sites.key(groups[0][0]),sites.key(groups[1][0]),'Private namespace stays isolated');
 const split={raw:{mode:'trial',needs:['food'],places:[{binding_id:'p',display_offers:[{need:'food',code:'P'}],access_tags:[]},{binding_id:'x',display_offers:[],access_tags:[{code:'X'}]}]}};
 const same={raw:{mode:'trial',needs:['food'],places:[{binding_id:'px',display_offers:[{need:'food',code:'P'}],access_tags:[{code:'X'}]}]}};
 const active={filters:{cats:new Set(['food']),offersOff:new Set(['other']),access:'X'},taxonomy:{offers:[{need:'food',code:'P'},{need:'food',code:'other'}]}};
 assert.equal(liveSiteFacetValues(split,active,'offer').length,0,'Split-site P must not inflate P facet under X');
 assert.equal(liveSiteFacetValues(same,active,'offer')[0],'P');
 split.raw.places[0].geometry=null;split.raw.places[1].geometry={type:'Point',coordinates:[12.5,41.9]};
 assert.equal(hasMatchingPoint(split,active),false,'A nonmatching site point must not count as a visible point');
 assert.equal(matchingLiveSites(split,active).length,0);assert.equal(matchingLiveSites(same,active).length,1);
 console.log('PASS explicit bindings, shared marker, namespace isolation and unlocated site retention');
})().catch(error=>{console.error(error);process.exitCode=1;});
