document.addEventListener('submit',event=>{
 if(event.target.id!=='service-form')return;
 event.preventDefault();event.stopImmediatePropagation();
 const {_sourceText,_evidence,...fields}=proposalFrom(event.target);
 if(fields.target)return toast('Per modificare una scheda esistente aprila nel catalogo di Community.');
 if(!fields.name?.trim()||!fields.address?.trim()||!cats.includes(fields.cat))return toast('Completa nome, indirizzo e categoria.');
 rememberDraft();saveWorkspace();
 const key=draftId||[fields.name,fields.address,fields.org||''].join(' · ');
 communityPreview('singolo',[{key:'singolo/'+key,fields,source:_sourceText,evidence:_evidence}]);
},true);
