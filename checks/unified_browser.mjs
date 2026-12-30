/** Exercise the operator shell in Chromium without persisting form values. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chromium} from '@playwright/test'

const {url,phase,uid,password,other,cid,release}=JSON.parse(readFileSync(0,'utf8'))
const browser=await chromium.launch()
const errors=[]
async function session(width,height){
 const page=await browser.newPage({viewport:{width,height},locale:'it-IT'})
 page.setDefaultTimeout(7500)
 page.on('pageerror',error=>errors.push('browser JavaScript '+error.name+' '+error.stack?.split('\n')[1]?.slice(0,120)))
 page.on('response',res=>{
  if(res.status()>=400&&res.url().includes('/static/'))errors.push('asset '+new URL(res.url()).pathname)
 })
 page.on('console',message=>{
  if(message.type()==='error'&&message.text().includes('Content Security Policy'))errors.push('CSP')
 })
 await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort())
 return page
}
async function capture(page,name){
 if(process.env.EGI_UNIFIED_CAPTURES)await page.screenshot({path:process.env.EGI_UNIFIED_CAPTURES+'/'+name+'.png',fullPage:true})
}
async function login(page,account,secret){
 await page.getByRole('link',{name:'Accedi'}).click()
 await page.locator('[name=login]').fill(account)
 await page.locator('[name=password]').fill(secret)
 await page.locator('form button[type=submit]').click()
 await page.getByRole('heading',{name:'Preparazioni',exact:true}).waitFor()
}
try{
 const page=await session(1440,940)
 if(phase==='create'){
  await page.goto(url+'/')
  await page.locator('.lang-it').click()
  await page.locator('#cta-primary').click()
  await page.getByText('Nessun catalogo pubblicato al momento.').waitFor()
  await capture(page,'wizard-empty')
  await page.getByRole('link',{name:'Apri EGI Community'}).click()
  await login(page,'debug',password)
  await capture(page,'library-empty')
  await page.getByRole('button',{name:/Nuova preparazione/}).click()
  await page.getByLabel('Nome della preparazione').fill('Centro Blu')
  await page.getByLabel('Nome della preparazione').press('Enter')
  await page.getByText('Il foglio è vuoto').waitFor()
  await page.getByText('Privata · Revisione 0').waitFor()
  await capture(page,'empty-sheet')
  await page.getByRole('button',{name:/Aggiungi ente/}).click()
  await page.getByLabel('Nome dell’ente').fill('Sportello Roma')
  await page.getByRole('button',{name:'Salva scheda'}).click()
  await page.getByText('Sportello Roma',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Salva versione'}).click()
  await page.getByText('Privata · Revisione 2').waitFor()
  await capture(page,'saved-sheet')
  const id=new URL(page.url()).pathname.split('/').at(-2)
  assert.match(id,/^[a-f0-9-]{36}$/)
  await page.getByRole('button',{name:'Esci',exact:true}).click()
  await page.getByRole('link',{name:'Accedi'}).waitFor()
  process.stdout.write(JSON.stringify({uid:id}))
 }else if(phase==='document'||phase==='reopen'||phase==='review'){
  const visitor=await session(390,844)
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const modal=page.locator('dialog[open]')
  const submit=async name=>{
   await modal.getByLabel('Motivazione').fill('Verificato')
   await modal.getByRole('button',{name,exact:true}).click()
   await modal.waitFor({state:'hidden',timeout:3100}).catch(async error=>{
    console.error('Decision failed',await modal.locator('.desk-error').textContent(),errors)
    throw error
   })
  }
  await page.goto(url+'/community')
  await login(page,'debug',password)
  if(phase!=='review'){
   const {worksheet}=await import('./worksheet_browser.mjs')
   await worksheet({page,phase,uid,capture,click,modal})
  }else{
   await page.getByRole('link',{name:'Coda',exact:true}).click()
   await page.getByLabel('Catalogo di lavoro').selectOption(cid)
   await click('＋ Proponi un servizio')
   await modal.getByLabel('Nome del servizio').fill('Centro Blu')
   await click('Invia alla coda')
   await page.locator('#review').getByText('Centro Blu').waitFor()
   await capture(page,'queue')
   await click('Rinvia')
   await submit('Rinvia')
   await click('Riprendi')
   await submit('Riprendi')
   await click('Verifica e correggi')
   await modal.getByLabel('Indirizzo web pubblico').fill('https://example.invalid')
   await submit('Salva correzione')
   await click('Accogli')
   await submit('Accogli')
   await page.getByRole('link',{name:'Apri Segnalazioni →'}).click()
   await click('Salva versione Segnalazioni')
   await submit('Salva versione')
   await page.getByText('Versione privata salvata.').waitFor()
  }
  if(phase!=='document'){
   if(phase==='reopen'){
    await page.getByLabel('Catalogo di lavoro').selectOption(cid)
    await page.locator('#review .delta').filter({hasText:'Roma-demo.csv'}).getByRole('button',{name:'Aggiungi pronte'}).click()
    await modal.getByRole('checkbox',{name:/Mensa Aurora/}).waitFor()
    await capture(page,'stage-sheet')
   }else await click('Aggiungi pronte')
   await click('Confronta')
   await click('Adotta nel catalogo')
   await submit('Conferma adozione')
   await page.getByText('Selezione privata aggiornata.').waitFor()
   await capture(page,'private')
   await click('Prepara pubblicazione')
   await submit('Crea versione da verificare')
   await click('Approva versione')
   await submit('Approva')
   await page.getByRole('button',{name:'Pubblica versione'}).waitFor()
   await visitor.goto(url+'/community/cataloghi')
   await visitor.getByText('Nessun catalogo pubblicato al momento.').waitFor()
   await capture(page,'approved')
   await click('Pubblica versione')
   await submit('Conferma pubblicazione')
   await page.getByText('Versione pubblicata.').waitFor()
   await visitor.reload()
   await visitor.getByRole('link',{name:/Consulta/}).click()
   await visitor.getByText('Centro Blu',{exact:true}).first().waitFor()
   if(phase==='reopen'){
    await visitor.getByText('Mensa Aurora',{exact:true}).first().waitFor()
    assert.equal(await visitor.getByText('Spazio Verde',{exact:true}).count(),0)
   }
   await capture(visitor,'visible')
   if(phase==='reopen'){
    const {followUp}=await import('./worksheet_browser.mjs')
    await followUp({page,visitor,cid,capture,click,modal,submit})
   }
  }
  process.stdout.write(JSON.stringify({ok:true}))
 }else if(phase==='layers'){
  await page.setViewportSize({width:390,height:844})
  const tiles=new Set()
  page.on('response',response=>{
   const name=new URL(response.url()).pathname
   if(response.status()===206&&name.endsWith('.pmtiles'))tiles.add(name.split('/').pop())
  })
  await page.goto(url+'/map?catalogue_id='+cid+'&lang=it')
  const tilt=page.locator('#view3d-toggle')
  const painted=async name=>{
   const canvas=page.locator('.maplibregl-map canvas').first()
   for(let i=0;i<30;i++){
    const image=await canvas.screenshot({timeout:2000})
    if(image.length>55000&&tiles.has('basemap.pmtiles')){
     await capture(page,name)
     return
    }
    await page.waitForTimeout(200)
   }
   throw Error('Map canvas did not fill with the local vector tiles')
  }
  try{
   await page.locator('[data-sheet=settings]').click()
   await page.locator('#map-renderer-switch[data-engine="2d"]').click()
   await tilt.waitFor({timeout:16000})
   await page.waitForFunction(()=>document.querySelector('.maplibregl-map canvas')?.width>100)
   if(await tilt.getAttribute('aria-pressed')==='true'){
    await tilt.click()
    await page.locator('#view3d-toggle[aria-pressed=false]').waitFor()
   }
   await page.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('basemap.pmtiles')))
   await painted('roma-flat')
   await tilt.click()
   await page.locator('#view3d-toggle[aria-pressed=true]').waitFor()
   await page.locator('[data-sheet=settings]').click()
   page.once('dialog',prompt=>prompt.accept())
   const popup=page.waitForEvent('popup')
   await page.locator('#open-community').click()
   const community=await popup
   await community.waitForURL('**/community/cataloghi?**')
   assert.equal(new URL(community.url()).searchParams.get('catalogue_id'),cid)
   await community.close()
   await page.bringToFront()
   await page.keyboard.press('Escape')
   await page.locator('#view3d-toggle[aria-pressed=true]').waitFor()
   await page.waitForTimeout(500)
   await painted('roma-tilted')
   assert.ok(tiles.has('basemap.pmtiles'))
   await tilt.click()
   await page.locator('#view3d-toggle[aria-pressed=false]').waitFor()
  }catch(error){
   await capture(page,'roma-failed')
   console.error('Tile files seen',Array.from(tiles),errors)
   throw error
  }
  process.stdout.write(JSON.stringify({ok:true}))
 }else if(phase==='published'){
  await page.goto(url+'/')
  await page.locator('.lang-it').click()
  await page.locator('#cta-primary').click()
  const loading=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/cataloghi/'+cid)
  await page.locator('.city-item').filter({hasText:'Roma'}).click()
  await page.waitForURL('**/map?**')
  assert.equal(new URL(page.url()).searchParams.get('catalogue_id'),cid)
  const response=await loading
  assert.equal(response.status(),200)
  assert.equal((await response.json()).release_id,release)
  await page.locator('#view-toggle').click()
  await page.locator('#poi-list').getByText('Remote',{exact:true}).first().waitFor({state:'attached'}).catch(async error=>{
   await capture(page,'map-first')
   console.error('Map results',(await page.locator('#poi-list').textContent()).slice(0,160),errors)
   throw error
  })
  await capture(page,'map-first')
  await page.locator('[data-sheet=settings]').click()
  await page.locator('#open-community').getByText('EGI Community',{exact:true}).waitFor()
  page.once('dialog',prompt=>prompt.accept())
  const tab=page.waitForEvent('popup')
  await page.locator('#open-community').click()
  const community=await tab
  community.setDefaultTimeout(7500)
  await community.waitForURL('**/community/cataloghi?**')
  assert.equal(new URL(community.url()).searchParams.get('catalogue_id'),cid)
  assert.equal(new URL(community.url()).searchParams.get('lang'),'it')
  assert.equal(new URL(page.url()).pathname,'/map')
  await community.getByRole('link',{name:/Consulta/}).click()
  await community.locator('#results .record').first().waitFor()
  assert.equal(await community.locator('#directory').getAttribute('data-release'),release)
  await community.getByText('Remote',{exact:true}).first().click()
  await community.locator('dialog[open]').waitFor()
  await capture(community,'public-card')
  const correction=await community.getByRole('link',{name:'Segnala una correzione'}).getAttribute('href')
  assert.equal(new URL(correction,url).searchParams.get('catalogue_id'),cid)
  assert.ok(new URL(correction,url).searchParams.get('version'))
  await community.locator('dialog button[aria-label=Chiudi]').first().click()
  const downloaded=community.waitForEvent('download')
  await community.locator('#export').click()
  assert.equal((await downloaded).suggestedFilename(),'service_at_location.csv')
  await community.goto(url+correction)
  const draft=community.locator('#visitor-form [name=text]')
  await draft.fill('Via di prova 22 <img src=x>')
  await community.getByRole('button',{name:'Salva bozza su questo dispositivo'}).click()
  await community.reload()
  await community.getByText('Bozza recuperata.').waitFor()
  assert.equal(await draft.inputValue(),'Via di prova 22 <img src=x>')
  await community.getByRole('button',{name:/Controlla la segnalazione/}).click()
  assert.equal(await community.locator('dialog img').count(),0)
  const submit='**/api/community/segnalazioni'
  await community.route(submit,async route=>{
   const received=await route.fetch()
   assert.equal(received.status(),200)
   await route.abort()
  },{times:1})
  await community.getByRole('button',{name:'Invia segnalazione'}).click()
  await community.getByText(/Invio non confermato/).first().waitFor()
  await community.reload()
  await community.getByRole('button',{name:/Controlla la segnalazione/}).click()
  await community.getByRole('button',{name:'Invia segnalazione'}).click()
  const receipt=await community.locator('#visitor-receipt').textContent()
  assert.equal(receipt.length,43)
  assert.ok(!community.url().includes(receipt))
  assert.ok(await community.evaluate(()=>!Object.keys(sessionStorage).some(k=>k.startsWith('egi.visitor.'))))
  await community.locator('[name=code]').fill(receipt)
  await community.getByRole('button',{name:'Verifica ricevuta'}).click()
  await community.locator('#visitor-status').getByText('Ricevuta',{exact:true}).waitFor()
  await login(community,'debug',password)
  await community.getByRole('button',{name:/Nuova preparazione/}).click()
  await community.getByLabel('Nome della preparazione').fill('Area privata')
  await community.getByLabel('Nome della preparazione').press('Enter')
  await community.getByText('Il foglio è vuoto').waitFor()
  const back=new URL(await community.locator('#backMap').getAttribute('href'),url)
  assert.equal(back.searchParams.get('catalogue_id'),cid)
  assert.equal(back.searchParams.get('lang'),'it')
  assert.equal(back.searchParams.has('version'),false)
  await community.getByRole('button',{name:'Esci',exact:true}).click()
  await community.getByRole('link',{name:'Accedi'}).waitFor()
  assert.equal(new URL(community.url()).searchParams.get('catalogue_id'),cid)
  assert.equal(new URL(page.url()).searchParams.get('catalogue_id'),cid)
  process.stdout.write(JSON.stringify({ok:true}))
 }else{
  await page.goto(url+'/community')
  await login(page,'debug',password)
  await page.getByRole('link',{name:'Apri foglio →'}).click()
  assert.equal(new URL(page.url()).pathname,'/moderazione/community/preparazioni/'+uid+'/foglio')
  await page.getByText('Sportello Roma',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Consulta fonti'}).click()
  await page.getByText('Nessuna fonte consultabile.').waitFor()
  await page.getByRole('button',{name:'Apri scheda Sportello Roma'}).click()
  await page.getByLabel('Nome dell’ente').fill('Sportello temporaneo')
  await page.getByRole('button',{name:'Salva scheda'}).click()
  await page.getByText('Sportello temporaneo',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Cronologia scheda'}).click()
  await page.locator('dialog input[type=checkbox][value=name]').check()
  await page.getByRole('button',{name:'Anteprima recupero'}).click()
  await page.getByLabel('Motivazione').fill('Recupero nome verificato')
  await capture(page,'recover')
  await page.getByRole('button',{name:'Recupera campi'}).click()
  await page.getByText('Sportello Roma',{exact:true}).waitFor()
  const restricted=await session(390,844)
  await restricted.goto(url+'/community')
  await login(restricted,'other',other)
  await capture(restricted,'mobile-empty')
  assert.equal(await restricted.getByText('Centro Blu').count(),0)
  const denied=await restricted.goto(page.url())
  assert.equal(denied.status(),403)
  process.stdout.write(JSON.stringify({uid}))
 }
 assert.deepEqual(errors,[])
}catch(error){
 console.error('Browser errors',errors)
 throw error
}finally{
 await browser.close()
}
