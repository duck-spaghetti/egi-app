/** Preserve transport/cycle presentation and origin/destination behavior at actual Interfaces. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {TransportLayer:T}=await env.load('features/transport/layer.js'),{CycleLayer:C}=await env.load('features/cycleways/layer.js');
 for(const [code,color] of [['A','#e87426'],['B','#0071bc'],['B1','#0071bc'],['C','#008c45']]){
  const badge=T.lineChip({mode:'metro',code,color:'#ffffff'});assert(badge.includes(color));assert(badge.includes('>Metro</span>'));assert(badge.includes('>'+code+'</span>'));
  assert(T.departuresHtml({availability:'available',departures:[{mode:'metro',code,times:[{time:'20:10',in_min:1}]}]}).includes(T.lineTag({mode:'metro',code,color:'#ffffff'})));
 }
 for(const [mode,label] of [['metro','Metro'],['rail','Treno'],['tram','Tram'],['bus','Autobus']]){
  const badge=T.lineChip({mode});assert(badge.includes(`title="${label}"`));assert(!badge.includes('undefined'));assert(!badge.includes('class="line-code"'),'mode-only badges omit the route identifier');
 }
 const groups=T.transportGroups([{mode:'metro',code:'A',route_id:'a'},{mode:'metro',code:'B',route_id:'b'},{mode:'bus',code:'64',route_id:'64'},{mode:'bus',code:'105',route_id:'105'}],{interactive:true});
 assert.equal((groups.match(/class="transport-mode line-mode"/g)||[]).length,2,'one mode label for all its lines');
 assert.equal((groups.match(/data-focus-route=/g)||[]).length,4,'each known line retains its selection identity');
 assert(!groups.includes('M Metro'));assert(T.transportGroup('tram',[],{expanded:true}).includes('transport-mode-icon'));
 assert(!T.stopIconHtml({transport_type:'bus',routes:[{code:'64',route_id:'64'}]},true,true).includes('transport-line'),'map never renders route-code chips, even highlighted and anchored');
 for(const mode of ['rail','tram','bus']){
  const icon=T.transportGroup(mode);assert(icon.includes('<svg'));assert(icon.includes('aria-hidden="true"'));assert(!icon.includes('transport-line-items'));
 }
 const compactMetro=T.stopIconHtml({transport_type:'metro',routes:[]});assert(compactMetro.includes('>M</span>'));assert(!compactMetro.includes('>Metro</span>'));
 assert(!T.transportGroup('metro').includes('transport-mode-icon'),'expanded Metro has no repeated M icon');
 for(const [mode,label] of [['rail','Treno'],['tram','Tram'],['bus','Bus']]){
  const badge=T.transportGroup(mode);assert(badge.includes('transport-mode-icon'));assert(badge.includes('>'+label+'</span>'));
 }
 const crowded=T.transportGroup('bus',Array.from({length:12},(_,i)=>({route_id:String(i),code:String(i)})),{interactive:true});
 assert(crowded.includes('>12 linee</button>'));assert(crowded.includes('aria-expanded="false"'));assert(crowded.includes(' hidden>'));
 assert.equal((crowded.match(/data-focus-route=/g)||[]).length,12,'all routes retained behind the disclosure');
 assert(!T.transportGroup('bus',[{code:'1'},{code:'2'},{code:'3'}]).includes('transport-lines-toggle'));
 for(const color of ['#2a6fb0','#b5651d']){
  assert.equal(T.lineColor('rail',color),'#00704A','unverified preview rail colors use mode green');
  const chip=T.lineTag({mode:'rail',code:'Metromare',color});assert(chip.includes('--line-color:#00704A'));assert(!chip.includes(color));
 }
 assert(T.popupHtml({kind:'stop',transport_type:'bus',name:'<b>x',routes:[]}).includes('&lt;b&gt;x'));
 assert(T.stopIconHtml({kind:'stop',transport_type:'tram',routes:[]}).includes('tl-tram'));
 assert(T.stopIconHtml({kind:'stop',transport_type:'bus',routes:[]}).includes('tl-bus'));
 assert(!T.stopIconHtml({kind:'stop',transport_type:'rail',routes:[{mode:'rail',display_code:'REG'}]}).includes('REG'));
 for(const mode of ['bus','tram','metro']){
  const props={kind:'stop',transport_type:mode,routes:[]};
  assert(!T.stopIconHtml(props).includes('tl-palina'),'compact symbols have no palina');
  const close=T.stopIconHtml(props,true,true);assert(close.includes('transport-group'));assert(close.includes('tl-near'));assert(close.includes('tl-ground'));
  assert(close.includes('tl-anchored'),'the same badge retains the exact ground anchor');
 }
 const start=T.palinaPresentation(19,19),middle=T.palinaPresentation(19.5,19),end=T.palinaPresentation(20,19);
 assert.equal(T.palinaPresentation(19,19,19).progress,1,'Leaflet max19 shows road sign');assert.equal(T.palinaPresentation(18,19,19).progress,0);
 assert.equal(start.progress,0);assert.equal(middle.progress,.5);assert.equal(end.progress,1);assert(middle.scale>start.scale);assert(end.scale<=.65);assert.equal(T.palinaPresentation(24,19).scale,.65);
 assert(!T.stopIconHtml({transport_type:'rail'},false,true).includes('tl-palina'),'rail keeps its existing symbol');
 assert(T.lineStyle('rail','#00704A').dashArray);assert.equal(T.lineColor('rail',null),'#00704A');
 assert(T.focusLineStyle('bus',null,'49').weight>T.lineStyle('bus').weight);assert.equal(T.focusLineStyle('metro','#E27439','A').color,'#E27439');
 assert.equal(T.lineLabelPoint({type:'LineString',coordinates:[[12.4,41.8],[12.5,41.9],[12.6,42]]}).join(','),'41.9,12.5');
 assert.equal(T.lineLabelPoint({type:'LineString',coordinates:[[12.4,41.8],[12.5,41.9],[12.6,42]]},[42,12.6]).join(','),'42,12.6');
 const live=T.directionTimes({realtime:[{time:'22:07',in_min:6,delay_min:4}],times:[{time:'22:03',in_min:2}]});
 assert(live.live);assert(live.text.includes('+4′'));assert(live.scheduled.includes('22:03'));
 assert(!T.directionTimes({realtime:[],times:[{time:'22:03',in_min:2}]}).live);
 const liveRows=T.departuresHtml({availability:'available',departures:[{code:'63',mode:'bus',times:[{time:'22:03',in_min:2}],realtime:[{time:'22:07',in_min:6,delay_min:4}]}]});assert(!liveRows.includes('tl-dep-scheduled">Orari programmati'));assert.equal((liveRows.match(/class="tl-live-dot"/g)||[]).length,1);assert.equal((liveRows.match(/class="tl-departure-time"/g)||[]).length,2,'one real-time arrival plus one scheduled arrival; delay stays on its own arrival');
 assert(T.alertsHtml([{header:'<Deviazione>',routes:['89']}]).includes('&lt;Deviazione&gt;'));
 const collapsed=T.alertsHtml([{header:'a',routes:['89','64']},{header:'b',routes:['89']},{header:'c',routes:['89']}],new Set(['89']));assert(collapsed.includes('3 avvisi'));assert(!collapsed.includes('64'));
 assert(T.realtimeNote({realtime:{status:'stale'}}).includes('non aggiornato'));
 assert.equal(T.timeText({time:'21:57',in_min:0}),'21:57 (in partenza)');
 const busy=T.departuresHtml({availability:'available',now:'22:20',alerts:[],departures:Array.from({length:12},(_,i)=>({code:'REG',mode:'rail',headsign:'D'+i,times:i<3?[{time:'22:30',in_min:10}]:[],realtime:[]}))});
 assert.equal((busy.match(/<li>/g)||[]).length,3);assert(busy.includes('9 altre destinazioni'));
 const untimed=T.popupHtml({kind:'stop',transport_type:'rail',name:'<Station>',routes:[],untimed:true});assert(untimed.includes('ODbL 1.0'));assert(!untimed.includes('Carico'));assert(!untimed.includes('Trenitalia'));assert(!untimed.includes('<Station>'));
 assert.equal(T.departuresHtml({availability:'available',departures:[]}), '');
 assert(T.departuresHtml({availability:'unavailable'}).includes('Orari non disponibili'),'errors remain explicit');
 assert(T.statusText({availability:'available',osm_rail:{availability:'available'},sources:[{availability:'unavailable'},{availability:'available',untimed:true}]}).includes('senza orari'));
 assert(C.style('lane').dashArray);assert(!C.style('separated').dashArray);assert.equal(C.style('unknown'),C.style('path'));
 assert(C.popupHtml({label:'Corsia',name:'<x>'}).includes('&lt;x&gt;'));assert(C.statusText({availability:'available',min_zoom:12,features:[]},11).includes('zoom 12'));
 const {Lifecycle}=await env.load('lifecycle.js'),scope=new Lifecycle();const {createTransport}=await env.load('features/transport/index.js');
 const line={route_id:'89',code:'89',mode:'bus',walk_min:2,distance_m:80,stop_name:'Piazza',stop_ids:['s1'],next:[{headsign:'Termini',times:[{time:'08:00',in_min:10}],realtime:[]}]};
 const group={stop_name:'Piazza',modes:['bus'],walk_min:2,distance_m:80,wheelchair:'yes',stop_ids:['s1'],lines:[line]};
 let response={availability:'available',lines:[line],stops:[group],alerts:[],now:'07:50'};
 const http={request:async()=>({ok:true,json:async()=>response}),post:async()=>({ok:true,json:async()=>response})};
 let pace=4;
 const module=createTransport({scope,http,getWalkingPace:()=>pace,sites:{key:()=>''},emit(){}});const poi={id:'p',place_id:'place',latitude:41.9,longitude:12.5,raw:{}};
 module.update({transitByPlace:{place:{surface:{...line,distance_m:250,walk_min:5},lines:1}},userLoc:null});
 assert.equal(module.badge(poi),'','surface transport is omitted from compact service metadata');
 const railGroup={mode:'rail',stop_name:'Roma Test',lines:[{mode:'rail',code:'REG'}]};
 module.update({transitByPlace:{place:{mode_groups:[{...group,mode:'bus'},railGroup,railGroup]}},userLoc:null});
 const compact=module.badge(poi);assert(compact.includes('Roma Test'));assert(!compact.includes('Piazza'));assert(!compact.includes('data-walk-distance'));assert.equal((compact.match(/summary-stop/g)||[]).length,1);
 for(const value of [3,6]){pace=value;assert.equal(module.badge(poi),compact,'summary contains no pace-dependent walk estimate');}
 env.get('[data-summary-transit-service="p"]').closest=()=>({hidden:false});
 pace=4;env.get('[data-transit-place]').dataset.transitPlace='place';await module.detail(poi);
 let html=env.get('[data-transit-place]').innerHTML;assert(html.includes('Piazza'));assert(html.includes('accessibile'));assert(!html.includes('08:00'),'destination has no origin countdown');
 module.update({transitByPlace:{},userLoc:{lat:41.9,lng:12.5,label:'Test'}});await module.origin();html=env.get('origin-transit-body').innerHTML;
 assert(html.includes('08:00 (tra 10 min)'));assert(html.includes('Test'));
 response={availability:'available',lines:[{...line,next:[]}],stops:[{...group,lines:[{...line,next:[]}]}]};await module.origin();html=env.get('origin-transit-body').innerHTML;assert(html.includes('89'));assert(!html.includes('Orari non disponibili'),'missing origin departures do not replace known line identity');
 response={availability:'available',lines:[{...line,untimed:true}],stops:[{...group,lines:[{...line,untimed:true}]}]};await module.detail(poi);assert(env.get('[data-transit-place]').innerHTML.includes('OpenStreetMap'));
 const oldNode=env.get('[data-transit-place]'),oldSummary=env.get('[data-summary-transit-service="p"]');
 const priorHtml=oldSummary.innerHTML,lateData=response;let release;response=new Promise(resolve=>{release=resolve;});const pending=module.detail(poi);
 oldNode.isConnected=false;oldSummary.isConnected=false;release(lateData);await pending;
 assert.equal(oldSummary.innerHTML,priorHtml,'late transport data cannot populate a detached summary');
 module.dispose();scope.dispose();console.log('PASS: actual transport presentation, origins, timetables, RT, alerts, untimed rail and cycleways');
})().catch(error=>{console.error(error);process.exitCode=1;});
