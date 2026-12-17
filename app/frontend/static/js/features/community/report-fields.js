/** Bind server-offered fields to the sites of the same viewed version. */
export function bindReportFields(form,targets){
 const controls=()=>targets?[...form.querySelectorAll('input,textarea,select')]:[form.elements.message];
 function sync(){
  if(!targets)return;
  const field=targets.fields.find(row=>row.key===form.elements.field_key.value),site=form.elements.binding_id;
  if(field?.binding_id){site.value=field.binding_id;site.disabled=true;}
  else if(field?.key==='item')site.disabled=false;
  else{site.value='';site.disabled=true;}
 }
 form.elements.field_key?.addEventListener('change',sync);sync();
 return {read(){return {field_key:form.elements.field_key.value,binding_id:form.elements.binding_id.value||null,kind:form.elements.kind.value,priority:form.elements.priority.value};},
  lock(value){controls().forEach(control=>{control.disabled=value;});if(!value)sync();}};
}
