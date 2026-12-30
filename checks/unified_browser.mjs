/** Exercise the operator shell in Chromium without persisting form values. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chromium} from '@playwright/test'

const {url,phase,uid,password,other}=JSON.parse(readFileSync(0,'utf8'))
const browser=await chromium.launch()
const errors=[]
async function session(width,height){
 const page=await browser.newPage({viewport:{width,height},locale:'it-IT'})
 page.setDefaultTimeout(7500)
 page.on('pageerror',()=>errors.push('browser JavaScript error'))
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
