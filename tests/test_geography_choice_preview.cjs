/** Render the actual decision preview against a controlled DOM; no network or writer. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {element}=require('./dom_fixture.cjs');
const source=fs.readFileSync('app/frontend/static/community/geography.js','utf8');
const body=source.slice(source.indexOf('function renderChoicePreview(){'),source.indexOf('function highlightCandidate(){'));
const fields=new Map();
const $=id=>{if(!fields.has(id))fields.set(id,element());return fields.get(id);};
const previous={latitude:41.9,longitude:12.5,precision:'unknown'};
const context={$,snapshot:{geography:previous,details:{address:'Via prova 1'},context:{target_kind:'derived'}},opened:{},selected:null,impact:{total:1},actions:{keep:'Punto mantenuto'},precisions:{unknown:'Precisione non indicata',civic_estimate:'Approssimazione al civico',street:'Sulla via'},pair:p=>p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude),approximate:p=>['civic_estimate','street','square'].includes(p),banner:p=>p==='civic_estimate'?'approssimazione al civico':'app. sulla via',text:(tag,value,className='')=>{const el=element(tag);el.textContent=value;el.className=className;return el;}};
vm.createContext(context);vm.runInContext(body,context);
$('geo-action').value='keep';
for(const [precision,expected] of [['civic_estimate','Approssimazione al civico'],['street','Sulla via'],['','Precisione non indicata']]){
 $('geo-precision').value=precision;context.renderChoicePreview();
 const result=$('geo-choice-preview').textContent;
 assert.ok(result.includes('Prima: 41.9, 12.5 · Precisione non indicata'));
 assert.ok(result.includes('Dopo: 41.9, 12.5 · '+expected));
 const banners=$('geo-choice-preview').children.filter(el=>el.className==='geo-banner');
 assert.equal(banners.length,precision?1:0);
 if(precision)assert.equal(banners[0].textContent,context.banner(precision));
 assert.equal(previous.precision,'unknown','preview must not mutate the current point');
}
context.opened={decision:{action:'keep'}};context.renderChoicePreview();
assert.ok($('geo-choice-preview').textContent.includes('Decisione già registrata: Punto mantenuto'));
assert.ok(!$('geo-choice-preview').textContent.includes('Dopo:'));
console.log('PASS: keep classification/banner, unchanged coordinates/baseline and immutable receipt view');
