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
  await community.locator('dialog button[aria-label=Chiudi]').first().click()
  const downloaded=community.waitForEvent('download')
  await community.locator('#export').click()
  assert.equal((await downloaded).suggestedFilename(),'service_at_location.csv')
  process.stdout.write(JSON.stringify({ok:true}))
 }else{
  await page.goto(url+'/community')
  await login(page,'debug',password)
  await page.getByRole('link',{name:'Apri foglio →'}).click()
  assert.equal(new URL(page.url()).pathname,'/moderazione/community/preparazioni/'+uid+'/foglio')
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
}finally{
 await browser.close()
}
