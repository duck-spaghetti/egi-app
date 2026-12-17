import {localFetch as fetch} from '../js/features/community/local-request.js';
document.querySelectorAll('[data-contribution]').forEach(form=>{
 form.onsubmit=async event=>{
  event.preventDefault();
  const result=form.querySelector('output');
  try{
   const response=await fetch('/api/queue/community/'+form.dataset.contribution,{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({expected:form.dataset.state,action:event.submitter.value})});
   if(!response.ok)throw Error((await response.json()).detail);
   location.reload();
  }catch(error){result.textContent=error.message}
 };
});
