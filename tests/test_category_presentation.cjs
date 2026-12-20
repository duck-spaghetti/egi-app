/** Category presentation preserves caller ownership and follows current language/context. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {createPresentation}=await environment().load('features/services/presentation.js');let language='it';
 const category=Object.freeze({id:1,slug:'orientamento',label:'Source label',color:'#123',icon_path:'/original.svg'});
 const state={categories:[category],lang:'it',userLoc:null};
 const model=createPresentation({snapshot:()=>state,context:{},translate:(key,params,fallback)=>key==='map.category_orientation'?(language==='it'?'Orientamento':'Orientation'):fallback||key});
 const raw=Object.freeze({name:'Service',organization_raw:'Organisation'}),poi=Object.freeze({id:'s',category_id:1,raw,latitude:41.9,longitude:12.5});
 const now=new Date('2026-12-18T12:00:00Z'),first=model.describe(poi,now);
 assert.equal(first.category.label,'Orientamento');assert.equal(first.category.icon_path,'/static/assets/icons/categories/orientamento.svg');assert.match(first.categoryBadge,/Orientamento/);
 first.category.label='Changed output';assert.equal(category.label,'Source label');assert.equal(model.describe(poi,now).category.label,'Orientamento');
 language='en';assert.equal(model.describe(poi,now).category.label,'Orientation');assert.match(model.describe(poi,now).categoryBadge,/Orientation/);
 state.categories=[Object.freeze({...category,label:'New revision',slug:'custom',icon_path:'/custom.svg'})];assert.equal(model.describe(poi,now).category.label,'New revision');assert.equal(model.describe(poi,now).category.icon_path,'/custom.svg');
 const unit=model.describe(Object.freeze({...poi,raw:Object.freeze({...raw,preview_unit:true,preview_categories:Object.freeze([])})}),now);assert.match(unit.categoryBadge,/Unità della fonte/);assert.doesNotMatch(unit.categoryBadge,/New revision/);
 assert.match(model.displayCategory({slug:'beni_essenziali'}).icon_path,/vestiti_coperte.svg$/);
 state.categories=[];const embedded=Object.freeze({...poi,category:Object.freeze({id:2,slug:'salute',label:'Salute'})});assert.equal(model.describe(embedded,now).category.slug,'salute');assert.equal(model.describe(poi,now).category,null);
 assert.equal(category.label,'Source label');console.log('PASS: category language/revision/unknown/unit and output isolation');
})().catch(error=>{console.error(error);process.exitCode=1;});
