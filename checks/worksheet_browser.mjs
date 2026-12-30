/** Validate visible editorial operations against a second process reading the same private database. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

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
  await click('Associa colonne')
  await modal.getByText(/4 righe di dati/).waitFor()
  await capture(page,'mapping')
  await click('Prepara schede')
  await grid.locator('tbody tr').nth(3).waitFor()
  assert.equal(await grid.locator('tbody tr').count(),4)
  await grid.locator('tr[data-row="1"] td.name .cut').first().click()
  assert.equal(await modal.count(),0)
  await capture(page,'first-grid')
  for(const n of [1,2]){
   await click('Apri scheda '+n)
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
