/** Shared site pin markup: single service, multi-category site, missing icon (no Leaflet). */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {pinHtml,iconPath,siteMarkers}=await env.load('features/map/pins.js');
 const food={slug:'mangiare',label:'Mangiare',color:'#f00',icon_path:'icons/food.svg'},
       bed={slug:'dormire',label:'Dormire',color:'#00f',icon_path:''};
 const describe=poi=>({category:poi.cat,kind:poi.id===3?'Dormitorio':'Mensa'});
 const single=pinHtml({cat:food},describe);
 assert.match(single,/place-dot single/);assert.match(single,/<img src="\/static\/assets\/icons\/food.svg"/,'compact dots retain their category icon');
 assert.match(single,/background:#f00/);assert(!single.includes('conic-gradient'));
 assert.match(pinHtml({cat:bed},describe),/place-dot single/,'missing category icon does not change dot geometry');
 assert.equal(iconPath('javascript:alert(1)'),null);assert.equal(iconPath('/static/assets/icons/a b.svg'),'/static/assets/icons/a b.svg');
 const pois=[{id:1,cat:food,latitude:41.9,longitude:12.5,title:'A'},{id:2,cat:food,latitude:41.9,longitude:12.5,title:'A'},{id:3,cat:bed,latitude:41.9,longitude:12.5,title:'A',raw:{facility_name:'Casa'}}];
 const sites={groups:list=>[list],siblings:poi=>pois.filter(p=>p.latitude===poi.latitude)};
 const [site]=siteMarkers(pois,{sites,describe});
 assert.deepEqual(Array.from(site.kinds),['Mensa','Dormitorio']);assert.equal(site.lat,41.9);assert.match(site.html,/place-dot multi/);assert.match(site.html,/<span class="site-total">3</);
 assert.match(site.html,/icons\/ui\/multiple-services.svg/);assert(!site.html.includes('conic-gradient'),'no category sectors');
 const mono=siteMarkers(pois.slice(0,2),{sites,describe})[0];assert.equal(mono.html,site.html,'fixed icon/frame and total remain stable when filtering categories');
 const filtered=siteMarkers(pois.slice(0,1),{sites,describe})[0];assert.equal(filtered.html,site.html);assert.equal(filtered.serviceCount,3);assert.match(filtered.label,/: 3 servizi/);
 assert.match(site.label,/^Diversi servizi: 3 servizi · /);
 const chosen=site.choose();assert.equal(chosen.items.length,3);assert.deepEqual([...chosen.matched],[1,2,3]);
 const unnamed=pois.map(p=>({...p,raw:{}}));
 assert.equal(siteMarkers(unnamed,{sites,describe})[0].name,'Diversi servizi');
 const singleSite=siteMarkers([unnamed[0]],{sites,describe})[0];assert.equal(singleSite.name,'Diversi servizi');
 const sameCategorySites={groups:list=>[list],siblings:()=>pois.slice(0,2)};
 const sameCategory=siteMarkers(pois.slice(0,2),{sites:sameCategorySites,describe})[0];
 assert.match(sameCategory.html,/place-dot multi/);assert.match(sameCategory.html,/site-total">2</);
 assert(sameCategory.html.includes('multiple-services.svg'),'every multiservice site retains its special icon, including one category');
 const translated=siteMarkers(unnamed,{sites,describe,translate:(key,p,f)=>key==='map.places.several'?'خدمات متعددة':f})[0];assert.equal(translated.compactName,'خدمات متعددة');
 const named=[{id:'named',title:'Service name',latitude:41.9,longitude:12.5,address:'Via Esempio, 1',raw:{facility_name:'Named place'}}],namedSites={groups:list=>[list],siblings:()=>named};
 assert.equal(siteMarkers(named,{sites:namedSites,describe})[0].name,'Named place','visible labels do not append addresses to names');
 const nameless=[{...named[0],raw:{}}],uniqueSites={groups:list=>[list],siblings:()=>nameless};assert.equal(siteMarkers(nameless,{sites:uniqueSites,describe})[0].name,'Service name');
 console.log('PASS: shared pin markup, labels and selection payload');
})().catch(error=>{console.error(error);process.exitCode=1;});
