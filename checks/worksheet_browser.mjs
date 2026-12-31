/** Validate visible editorial operations against a second process reading the same private database. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

/** Exercise new deliveries and version-checked library actions without SQL shortcuts. */
export async function exerciseOriginals({page,capture,phase,uid}){
 const library=page.url()
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 const known=async name=>{
  await page.getByRole('button',{name:/Nuova preparazione/}).click()
  await page.locator('#known-file').setInputFiles('tests/fixtures/worksheet/'+name)
 }
 if(phase==='upload'){
  const sheets=[]
  for(const name of ['Roma-demo.csv','Elenco.json','Fonte-comune.json']){
   await known(name)
   const confirm=page.getByRole('button',{name:'Carica originale'})
   await confirm.waitFor()
   if(!sheets.length)await capture(page,'transfer-confirm')
   const receipt=page.waitForResponse(r=>r.url().endsWith('/api/worksheet/upload'))
   await confirm.click()
   const response=await receipt
   assert.equal(response.status(),200)
   await page.waitForURL('**/preparazioni/*/foglio*')
   const id=new URL(page.url()).pathname.split('/').at(-2)
   assert.match(id,/^[a-f0-9-]{36}$/)
   await page.getByRole('heading',{name:'Come vuoi importare il file?'}).waitFor()
   sheets.push(id)
   await page.goto(library)
  }
  assert.equal(new Set(sheets).size,3)
  await capture(page,'three-originals')
  return {uid:sheets[0]}
 }
 await page.getByLabel('Azioni per Roma-demo.csv').click()
 await click('Rinomina')
 await page.getByLabel('Nome della preparazione').fill('Roma Nord')
 await click('Salva')
 await page.getByLabel('Azioni per Roma Nord').click()
 await page.locator('.prepMenu:visible').getByText('Elimina',{exact:true}).click()
 await page.locator('dialog[open]').getByRole('button',{name:'Elimina',exact:true}).click()
 await page.getByText('Cestino · 1',{exact:true}).click()
 await capture(page,'bin')
 await click('Ripristina')
 await page.getByLabel('Azioni per Roma Nord').waitFor()
 await known('Roma-demo.csv')
 await page.getByRole('link',{name:/Riprendi Roma Nord/}).click()
 await page.waitForURL('**/'+uid+'/foglio*')
 await page.locator('.grid .badge.ready').nth(1).waitFor()
 await capture(page,'resumed-renamed')
 return {uid}
}

export async function worksheet({page,phase,uid,capture,click,modal}){
 const sample='tests/fixtures/worksheet/Roma-demo.csv'
 const grid=page.locator('.grid')
 try{
  await page.getByRole('button',{name:/Nuova preparazione/}).click()
  await page.locator('#known-file').setInputFiles(sample)
  await page.getByRole('link',{name:/Riprendi Roma-demo/}).click()
  assert.equal(new URL(page.url()).pathname,'/moderazione/community/preparazioni/'+uid+'/foglio')
  if(phase==='reopen'){
   await grid.locator('.badge.ready').nth(1).waitFor()
   await grid.getByText('Via del Corso 22 Roma',{exact:true}).first().waitFor()
   await page.getByRole('link',{name:'Cataloghi →'}).click()
   return
  }
  await click('Continua importazione')
  await click('Salta e vai al mapping')
  await click('Accetta suggerimenti')
  await modal.getByText(/4 righe da importare/).waitFor()
  await capture(page,'mapping')
  await click('Conferma e apri il foglio')
  await grid.locator('tbody tr').nth(3).waitFor()
  assert.equal(await grid.locator('tbody tr').count(),4)
  await grid.locator('tr[data-row="1"] td.name .cut').first().click()
  assert.equal(await modal.count(),0)
  await capture(page,'first-grid')
  for(const n of [1,2]){
   await click('Apri scheda '+n)
   await click('Modifica scheda')
   await modal.locator('summary').click()
   if(n===1){
    assert.equal(await modal.locator('[name=number]').inputValue(),'1')
    await modal.locator('[name=street]').fill('Via del Corso')
    await modal.locator('[name=number]').fill('22')
    await modal.locator('[data-basis=number]').getByText(/senza riscontro/).waitFor()
    await capture(page,'proof')
   }
   await modal.locator('[name=reason]').fill('Verificato sul campione')
   await click('Conferma offerta')
   await grid.locator('.badge.ready').nth(n-1).waitFor()
  }
  await click('Apri scheda 1')
  await click('Modifica scheda')
  await click('Verifica indirizzo')
  await modal.getByLabel('Latitudine').fill('41.9')
  await modal.getByLabel('Longitudine').fill('12.48')
  await modal.getByLabel('Fonte del riscontro').fill('Coordinate sintetiche')
  await click('Registra riscontro')
  await modal.getByRole('combobox',{name:'Decisione',exact:true}).selectOption('yes')
  await modal.locator('[name=reason]').fill('Riscontro di prova')
  await capture(page,'position')
  await click('Conferma decisione')
  await modal.waitFor({state:'hidden'})
  await page.getByLabel('Seleziona riga 3').check()
  await page.getByLabel('Seleziona riga 4').check()
  await click('Rinvia')
  await grid.locator('.badge.later').nth(1).waitFor()
  await click('↶ Annulla')
  await grid.locator('.badge.evidence').nth(1).waitFor()
  await click('Copia di lavoro')
  await grid.locator('td[data-field=number]').getByText('22',{exact:true}).waitFor()
  await click('Originale')
  await grid.locator('td[data-field=civico]').getByText('1',{exact:true}).waitFor()
  await capture(page,'literal')
  await click('Schede EGI')
  await click('Operatore')
  await click('Salva versione')
  await page.getByRole('link',{name:'Cataloghi →'}).waitFor()
  await capture(page,'reviewed')
  await page.getByRole('link',{name:'Riepilogo'}).click()
  const downloaded=page.waitForEvent('download')
  await page.getByRole('link',{name:'Scarica originale'}).click()
  const path=await (await downloaded).path()
  assert.deepEqual(readFileSync(path),readFileSync(sample))
 }catch(error){
  if(!page.isClosed()){
   await capture(page,'failed-'+phase)
   console.error('Worksheet',await page.locator('.error:visible,#toast:visible').allTextContents())
  }
  throw error
 }
}

/** Change the Tuesday schedule and compare an independent second source in the same catalogue. */
export async function followUp({page,visitor,cid,capture,click,modal,submit}){
 const sheet=name=>page.locator('#review .delta').filter({hasText:name})
 const open=name=>sheet(name).getByRole('link',{name:'Apri foglio'}).click()
 const stage=name=>sheet(name).getByRole('button',{name:'Aggiungi pronte'}).click()
 async function save(){
  await click('Operatore')
  await click('Salva versione')
  await page.getByText('Versione privata salvata',{exact:true}).waitFor()
  await page.getByRole('link',{name:'Cataloghi →'}).click()
  if(await page.getByLabel('Catalogo di lavoro').inputValue()!==cid)await page.getByLabel('Catalogo di lavoro').selectOption(cid)
 }
 async function hours(end){
  await visitor.reload()
  await visitor.getByText('Centro Blu',{exact:true}).first().click()
  await visitor.locator('dialog[open]').getByText(new RegExp('09:00.*'+end+':00')).first().waitFor()
  await capture(visitor,'public-'+end)
 }
 async function compare(){
  await stage('Elenco.json')
  const second=modal.locator('select[name=second]')
  await modal.locator('select[name=first]').selectOption({index:1})
  const blue=await second.locator('option').filter({hasText:'Centro Blu'}).getAttribute('value')
  await second.selectOption(blue)
  await click('Confronta')
  await page.getByText('Possibile doppione',{exact:true}).waitFor()
 }
 try{
  await open('Roma-demo.csv')
  await click('Apri scheda 2')
  await click('Modifica scheda')
  await modal.locator('[name=hours]').fill('Martedì 9-13')
  await modal.locator('[name=reason]').fill('Orario aggiornato')
  await click('Salva correzione')
  await modal.waitFor({state:'hidden'})
  await page.locator('.grid').getByText('Martedì 9-13',{exact:true}).waitFor()
  await save()
  await stage('Roma-demo.csv')
  await click('Confronta')
  await page.getByText(/Modificata ·/).waitFor()
  await click('Adotta nel catalogo')
  await submit('Conferma adozione')
  await page.getByText('Selezione privata aggiornata.').waitFor()
  await hours('12')
  await click('Prepara pubblicazione')
  await submit('Crea versione da verificare')
  await click('Approva versione')
  await submit('Approva')
  await hours('12')
  await click('Pubblica versione')
  await submit('Conferma pubblicazione')
  await page.getByText('Versione pubblicata.').waitFor()
  await hours('13')
  await open('Elenco.json')
  await click('Continua importazione')
  await click('Salta e vai al mapping')
  await click('Accetta suggerimenti')
  await click('Conferma e apri il foglio')
  await click('Apri scheda 1')
  await click('Modifica scheda')
  await modal.locator('[name=reason]').fill('Verificato')
  await click('Conferma offerta')
  await page.locator('.grid .badge.ready').waitFor()
  await save()
  await compare()
  await click('Unisci')
  for(const field of await modal.locator('select').all()){
   const label=await field.locator('..').evaluate(el=>el.firstChild.textContent)
   const source=label==='Descrizione'?'Elenco.json':'Roma-demo.csv'
   const matches=field.locator('option').filter({hasText:source})
   await field.selectOption(await matches.count()?await matches.first().getAttribute('value'):{index:1})
  }
  await capture(page,'pair')
  await submit('Conferma unione')
  await page.getByText('Decisione registrata',{exact:true}).waitFor()
  await click('Annulla confronto')
  await submit('Annulla confronto')
  await compare()
  await click('Tieni separate')
  await submit('Conferma distinzione')
  await click('Adotta nel catalogo')
  await submit('Conferma adozione')
  await page.getByText('Selezione privata · 3 erogazioni',{exact:true}).waitFor()
  await capture(page,'distinct')
  await visitor.reload()
  await visitor.getByText('2 risultati',{exact:true}).waitFor()
  assert.equal(await visitor.getByText('Portico Blu',{exact:true}).count(),0)
 }catch(error){
  if(!page.isClosed()){
   await capture(page,'failed-review')
   await capture(visitor,'failed-public')
   console.error('Private review',await page.locator('.error:visible,#toast:visible,#desk-message:visible').allTextContents())
  }
  throw error
 }
}
