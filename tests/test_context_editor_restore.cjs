/** Exclusive history recovery restores the existing ordinary editor registration. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {registerContextEditor,hasPendingContextEdits}=await env.load('features/community/context-links.js');
 let ordinaryDirty=true;const undo=registerContextEditor({dirty:()=>ordinaryDirty,save:async()=>false});
 assert.equal(hasPendingContextEdits(),true);
 ordinaryDirty=false;assert.equal(hasPendingContextEdits(),false);
 let recoveryDirty=true;const release=registerContextEditor({dirty:()=>recoveryDirty,save:async()=>false});
 assert.equal(hasPendingContextEdits(),true);recoveryDirty=false;assert.equal(hasPendingContextEdits(),false);
 release();ordinaryDirty=true;assert.equal(hasPendingContextEdits(),true,'Leaving exclusive recovery restores the exact former editor guard');
 undo();assert.equal(hasPendingContextEdits(),false);
 console.log('PASS exclusive recovery guard restores ordinary dirty/save owner without duplicated navigation');
})().catch(error=>{console.error(error);process.exitCode=1;});
