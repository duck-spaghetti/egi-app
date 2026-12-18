/** Explicit report retries retain the original text/key; mounting never sends anything. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const requests=[],listeners={},nodes={};
 const pid='99000000-0000-0000-0000-000000000001',item='99100000-0000-0000-0000-000000000001',version='99200000-0000-0000-0000-000000000001';
 const button={disabled:true},form={elements:{message:{value:'Original private error',disabled:false}},addEventListener:(name,fn)=>listeners[name]=fn,querySelector:()=>button,reportValidity:()=>true};
 nodes['private-report-form']=form;nodes['private-report-bootstrap']={textContent:JSON.stringify({preparation_id:pid,item_id:item,viewed_version_id:version})};
 nodes['private-report-status']={textContent:''};nodes['private-report-reconnect']={hidden:true,addEventListener(){}};
 const root={getElementById:name=>nodes[name]||null,querySelector:name=>name==='[data-preparation]'?{dataset:{preparation:pid}}:{content:'form-secret'},addEventListener(){}};
 const env=environment({document:root,Headers:globalThis.Headers,location:{href:'http://localhost/community/preparazioni/'+pid+'/segnalazioni/nuova',origin:'http://localhost'},crypto:{randomUUID:()=> '99300000-0000-0000-0000-000000000001'},fetch:async(url,options)=>{
  requests.push({url,options});const ok=requests.length>1;
  const value=ok?{report_id:'report-id',receipt:'receipt-id',preparation_id:pid}:{error:'context_unavailable'};
  return {ok,status:ok?200:503,headers:{get:()=> 'application/json'},json:async()=>value,clone:()=>({json:async()=>value})};
 }});
 await env.load('features/community/private-reports.js');
 assert.equal(requests.length,0,'opening and binding the form never submit');assert.equal(button.disabled,false,'button enables only after listeners are bound');
 listeners.input();await listeners.submit({preventDefault(){}});
 assert.equal(requests.length,1);assert.equal(form.elements.message.disabled,true);
 assert.equal(button.textContent,'Riprova lo stesso invio');assert(!form.hidden);
 form.elements.message.value='Changed after uncertain response';
 await listeners.submit({preventDefault(){}});
 assert.equal(requests.length,2);assert.equal(requests[0].options.body,requests[1].options.body,'uncertain retry reuses both original message and key');
 assert(requests.every(row=>new URL(row.url).pathname==='/api/community/preparazioni/'+pid+'/segnalazioni'));
 assert.equal(requests[0].options.headers.get('X-EGI-Local-Token'),'form-secret');
 assert.equal(form.hidden,true);assert(nodes['private-report-status'].textContent.includes('receipt-id'));
 assert(nodes['private-report-status'].textContent.includes('non è stata modificata'));
 console.log('PASS private report form: zero automatic sends, original retry, local token, safe receipt text');
})().catch(error=>{console.error(error);process.exitCode=1;});
