/** Local trial lists keep immutable display copies without public requests or payloads. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
function memory(){const data=new Map();return {data,all:async()=>structuredClone([...data.values()]),mutate:async(key,update)=>{const next=update(structuredClone(data.get(key)));if(next===null)data.delete(key);else if(next!==undefined)data.set(key,structuredClone(next));return next;}};}
(async()=>{
 const env=environment({crypto:require('node:crypto').webcrypto});
 const {createFavorites,publicCard}=await env.load('features/favorites/store.js');
 const {createCollections}=await env.load('features/favorites/collections.js');
 const store=memory(),context='trial/'+id(20),otherContext='trial/'+id(21);
 let calls=0,publicCalls=0,fail=false,serial=30;
 const card={id:id(1),item_version_id:id(2),context_key:context,mode:'trial',access_scope:'local',row_schema_version:1,
  data_status:'egi_live_trial',name:'Trial service',description:'Display description',
  place:{id:id(3),address:'Display address',geometry:{type:'Point',coordinates:[12.5,41.9]}},
  geography:{state:'to_verify',valid:false,latitude:41.9,longitude:12.5,review_id:'private-review'},
  catalogue_details:{description:'Structured description',contacts:[{channel:'phone',value:'123',evidence:['private-proof']}],
   schedules:[{scope:'service',intervals:[{weekday:'mon',start:'10:00',end:'11:00',raw_ref:'private-raw'}]}],private_note:'private-note'},
  original:'private-original',local_token:'private-token',actions:[{href:'/community/private'}]};
 const options={territory:'roma',store,catalogueContext:context,lookupLocal:async key=>{calls++;if(fail)throw Error('session-invalid');assert.equal(key,id(1));return card;},request:async()=>{publicCalls++;throw Error('public lookup forbidden');},token:()=>id(serial++)};
 const favorites=createFavorites(options),collections=createCollections(options);
 await favorites.save(id(1),'it');
 const saved=(await favorites.list())[0];
 assert.equal(saved.card.item_version_id,id(2));assert.equal(saved.card.catalogue_details.description,'Structured description');
 const text=JSON.stringify(saved);
 for(const forbidden of ['coordinates','latitude','longitude','private-review','private-proof','private-raw','private-note','private-original','private-token','/community/private'])assert(!text.includes(forbidden),forbidden);
 assert.equal((await createFavorites({territory:'roma',store}).list()).length,0,'public favorites cannot see trial copies');
 assert.equal((await createFavorites({...options,catalogueContext:otherContext}).list()).length,0,'another trial cannot see copies');
 assert.throws(()=>publicCard(card));
 const list=await collections.create('My local list');await collections.cards(list).saveCopy(saved);
 assert.equal((await collections.cards(list).list()).length,1);
 assert.equal((await createCollections({territory:'roma',store}).list()).length,0,'public collections cannot see trial lists');
 assert.equal((await createCollections({...options,catalogueContext:otherContext}).list()).length,0,'other trial lists are separate');
 await assert.rejects(createFavorites({...options,catalogueContext:otherContext}).saveCopy(saved),/invalid-local-card/);
 const before=calls;await favorites.refresh();assert.equal(calls,before,'trial snapshots are not automatically refreshed');
 fail=true;await assert.rejects(favorites.save(id(1)),/session-invalid/);
 assert.equal((await favorites.list())[0].updatedAt,saved.updatedAt,'failed authorized lookup preserves existing copy');
 await favorites.remove(id(1));assert.equal((await favorites.list()).length,0);assert.equal((await collections.cards(list).list()).length,1);
 assert.equal(publicCalls,0);
 console.log('PASS trial favorites/collections: context isolation, versioned safe copies, denied refresh, no public API or raw payloads');
})().catch(error=>{console.error(error);process.exitCode=1;});
