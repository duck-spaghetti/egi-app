/** Visual site evidence never replaces authoritative IDs or merges nearby sites. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {createSites}=await environment().load('features/map/sites.js');
 const row=(id,change={})=>({id,place_id:'place-'+id,address:'Via Marsala, 95',latitude:41.89852,longitude:12.50825,
  raw:{name:'Binario 95',source_code:'helpinet',delivery_mode:'in_person',place:{}},...change});
 const rows=[row('a'),row('b'),row('c',{raw:{name:'Altro ente',source_code:'helpinet',delivery_mode:'in_person'}}),
  row('d',{raw:{name:'Binario 95',source_code:'helpinet',delivery_mode:'itinerant'}}),
  row('e',{raw:{name:'Binario 95',source_code:'helpinet',delivery_mode:'in_person',place:{is_protected_address:true}}}),
  row('f',{longitude:12.50826}),row('g',{address:''}),row('h',{place_id:'place-a',raw:{name:'Altro servizio'}})];
 const before=JSON.stringify(rows),sites=createSites({context:{canonical:true},snapshot:()=>({pois:rows})});
 assert.equal(sites.key(rows[0]),sites.key(rows[1]));assert.equal(sites.key(rows[0]),sites.key(rows[7]));
 for(const row of rows.slice(2,7))assert.notEqual(sites.key(row),sites.key(rows[0]));
 assert.equal(sites.siblings(rows[0]).length,3);assert.equal(sites.groups(rows).length,6);
 assert.equal(JSON.stringify(rows),before);sites.dispose();
 console.log('PASS: shared place identity and conservative fixed-site grouping, distinct/itinerant/protected/missing evidence isolation');
})().catch(error=>{console.error(error);process.exitCode=1;});
