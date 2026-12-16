function submitReadyRows(){
 if(!storageReady||s.pendingOperation)return toast('Completa le modifiche prima di inviare.');
 const rows=s.rows.filter(row=>row.ready&&!row.mergedInto&&!row.incomplete&&!issues(s,row).length);
 if(!rows.length)return toast('Dichiara pronte le schede e risolvi i punti aperti prima di inviare.');
 communityPreview('gruppo',rows.map(row=>({
  key:KEY+'/'+row.id,ready:true,fields:{...row.values,cat:row.category},
  evidence:row.evidence,source:{...s.source,filename:s.filename,original:row.raw,
   geography:row.geo,taxonomy:row.taxonomyReceipt}
 })));
}
