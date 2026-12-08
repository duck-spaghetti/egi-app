/** Published address grouping is visual only; IDs, protected and remote evidence remain intact. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {createSites,placeTitle,placeAddress,addressKey}=await environment().load('features/map/sites.js');
 const row=(id,change={})=>({id,place_id:'place-'+id,address:'Via Marsala, 95, 00185 Roma RM, Italia',latitude:41.89852,longitude:12.50825,
  raw:{name:'Binario 95',source_code:'helpinet',delivery_mode:'in_person',place:{}},...change});
 const rows=[row('a'),row('b'),row('c',{raw:{name:'Altro ente',source_code:'other',delivery_mode:'in_person'}}),
  row('d',{raw:{name:'Distribuzione',source_code:'helpinet',delivery_mode:'itinerant'}}),
  row('e',{raw:{name:'Binario 95',source_code:'helpinet',delivery_mode:'in_person',place:{is_protected_address:true}}}),
  row('f',{longitude:12.50826}),row('g',{address:''}),row('h',{place_id:'place-a',raw:{name:'Altro servizio'}}),
  row('i',{address:'Via Marsala, 96, 00185 Roma RM, Italia'}),row('j',{raw:{delivery_mode:'remote'}}),
  row('k',{address:'Via Marsala, 95, Roma, RM, Italia'}),row('l',{address:'Via Marsala, 95, Milano, MI, Italia'})];
 assert.notEqual(addressKey('Via Roma, 12345, Roma'),addressKey('Via Roma, 54321, Roma'),'ambiguous five-digit civic segments remain distinct');
 assert.notEqual(addressKey('Via 12345, Roma'),addressKey('Via 54321, Roma'),'numeric street names remain distinct');
 const before=JSON.stringify(rows),sites=createSites({context:{canonical:true},snapshot:()=>({pois:rows})});
 for(const i of [1,2,3,5,7,10])assert.equal(sites.key(rows[i]),sites.key(rows[0]));
 for(const i of [4,6,8,9,11])assert.notEqual(sites.key(rows[i]),sites.key(rows[0]));
 assert.equal(sites.siblings(rows[0]).length,7);assert.equal(sites.groups(rows).length,6);
 assert.equal(placeTitle(rows.slice(0,2)),'Binario 95');
 assert.equal(placeTitle([rows[0],rows[2]]),rows[0].address);
 assert.equal(placeAddress([rows[0],rows[10]]),rows[0].address);
 assert.equal(placeTitle([rows[0],{...rows[1],raw:{}}]),rows[0].address,'missing names cannot establish a shared title');
 assert.equal(JSON.stringify(rows),before);sites.dispose();
 console.log('PASS: shared address across names/sources/coordinates and itinerant points; civic/city/protected/remote isolation; stable title fallback');
})().catch(error=>{console.error(error);process.exitCode=1;});
