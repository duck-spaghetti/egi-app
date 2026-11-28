/** Real Chromium acceptance on the exclusively owned worksheet/visitor fixture. */
const {chromium,expect} = require('@playwright/test');
const [base,mode] = process.argv.slice(2);
async function holdResponse(page, suffix) {
  await page.evaluate(suffix => {
    const original = globalThis.fetch;
    globalThis.fetch = async (...args) => {
      const response = await original(...args);
      if (args[1]?.method === 'POST' && response.url.endsWith(suffix)) {
        globalThis.fetch = original;
        await new Promise(resolve => { globalThis.releaseWorksheetResponse = resolve; });
      }
      return response;
    };
  }, suffix);
}
async function releaseResponse(page) {
  await page.evaluate(() => {
    globalThis.releaseWorksheetResponse();
    delete globalThis.releaseWorksheetResponse;
  });
}
async function uploadEdition(page,file,recordPath) {
  await page.locator('#edition-upload input[type=file]').setInputFiles(file);
  if (recordPath) {
    await page.locator('#edition-upload summary').click();
    await page.locator('[name=record_path]').fill(JSON.stringify(recordPath));
  }
  const grid=page.locator('#worksheet-data');
  const previous=await grid.getAttribute('data-edition');
  const received=page.waitForResponse(r=>r.url().endsWith('/edizioni') && r.request().method()==='POST');
  await page.getByRole('button',{name:'Carica file'}).click();
  const response=await received;
  expect(response.ok()).toBe(true);
  await expect(page.locator('#edition-status')).toContainText('File registrato');
  await expect(grid).toHaveAttribute('data-edition',/^[0-9a-f-]{36}$/);
  if (previous) await expect(grid).not.toHaveAttribute('data-edition',previous);
  await expect(grid).toBeVisible();
}
async function expectMappings(page,expected) {
  const selects=page.locator('#mapping-fields select');
  await expect(selects).toHaveCount(expected.length);
  expect(await selects.evaluateAll(nodes=>nodes.map(node=>[
    node.labels[0].firstChild.textContent.trim(),node.value
  ]))).toEqual(expected);
}
async function ambiguousCsv(page) {
  await uploadEdition(page,'tests/fixtures/worksheet-ambiguous.csv');
  await expectMappings(page,[['Ente',''],['Organizzazione',''],['Corso','course']]);
  console.log('PASS · competing Italian headings await a choice; the independent field is suggested.');
}
async function worksheet(page,format) {
  await page.setViewportSize({width:format==='csv'?1280:390,height:844});
  await page.goto(base+'/_fixture/access');
  await page.locator('#worksheet-link').click();
  const csv=format==='csv';
  const deepPath=[...Array.from({length:34},(_,i)=>'part'+i),'k'.repeat(2050)];
  const nested=deepPath.reduceRight((value,key)=>({[key]:value}),'Campo profondo');
  if (csv) {
    await uploadEdition(page,'tests/fixtures/worksheet-italian.csv');
    await expectMappings(page,[['Ente','organization_name'],['Alternativa',''],['Sede','address'],
      ['Orari','schedules'],['Corso','course'],['Ambito','scope'],['Non mappato','']]);
    await expect(page.locator('#mapping summary')).toContainText('Mappatura suggerita (5)');
    await expect(page.locator('#worksheet-rows').getByRole('button',{name:'Leggi fonte originale'})).toHaveCount(0);
  } else {
    const content=JSON.stringify({scuole:[{nome:'Sportello, Città',altro:'Altro',orari:'Pre-A1 - Mar, Gio - Dalle 18:00 alle 20:00\nA1 - Lun, Mer - Dalle 18:00 alle 20:00',extra:{v:'Due righe',
      lista:Array.from({length:450},()=>({valore:0})),exact:'__NUMBERS__',nested}}]})
      .replace('"__NUMBERS__"', '{"intero":9007199254740993,"decimale":0.123456789012345678901234}');
    await uploadEdition(page,{name:'caso.json',mimeType:'application/json',buffer:Buffer.from(content)},['scuole']);
  }
  const first=page.locator('#worksheet-rows article').first();
  if (!csv) {
    const search=page.locator('#worksheet-filter');
    await search.fill('9007199254740993');
    await expect(first).toBeVisible();
    await search.fill('9007199254740992');
    await expect(first).toHaveCount(0);
    await search.fill('');
  }
  await first.getByLabel('Selezionata').check();
  await expect(page.locator('#edition-status')).toHaveText('Modifica salvata.');
  await expect(first.getByLabel('Selezionata')).toBeChecked();
  await expect(page.locator('#mapping summary')).toContainText('Mappatura suggerita');
  await expect(page.locator('#mapping-fields select').first()).toHaveValue(csv?'organization_name':'name');
  const selects=page.locator('#mapping-fields select');
  await selects.nth(0).selectOption('name');
  if (csv) {
    await holdResponse(page,'/mappatura/anteprima');
    await page.locator('#mapping-preview').click();
    await page.waitForFunction(()=>typeof globalThis.releaseWorksheetResponse==='function');
    await selects.nth(0).selectOption('description');
    await releaseResponse(page);
    await expect(page.locator('#mapping-preview')).toBeEnabled();
    await expect(page.locator('#mapping-apply')).toBeDisabled();
    await selects.nth(0).selectOption('name');
  } else {
    expect(await selects.count()).toBeLessThanOrEqual(32);
    await selects.nth(2).selectOption('schedules');
    await page.getByLabel('Altro percorso JSON').fill('["extra","exact"]');
    await page.getByRole('button',{name:'Aggiungi percorso'}).click();
    await selects.last().selectOption('description');
    await page.getByLabel('Altro percorso JSON').fill(JSON.stringify(['extra','nested',...deepPath]));
    await page.getByRole('button',{name:'Aggiungi percorso'}).click();
    await selects.last().selectOption('cost_note');
  }
  await page.locator('#mapping-preview').click();
  await expect(page.locator('#mapping-apply')).toBeEnabled();
  await page.locator('#mapping-apply').click();
  await expect(first.getByRole('textbox',{name:/^Nome/})).toHaveValue('Sportello, Città');
  const name=first.getByRole('textbox',{name:/^Nome/});
  if (csv) {
    await holdResponse(page,'/righe');
    await name.fill('Prima correzione');
    await first.getByRole('button',{name:'Salva Nome'}).click();
    await page.waitForFunction(()=>typeof globalThis.releaseWorksheetResponse==='function');
    await name.fill('Correzione operatore');
    await releaseResponse(page);
    await expect(first).toContainText('corretto');
    await expect(name).toHaveValue('Correzione operatore');
  } else {
    await expect(first.getByRole('textbox',{name:'Dettagli sui costi'})).toHaveValue('Campo profondo');
    const precise=first.getByRole('textbox',{name:/^Descrizione/});
    const incoming=await precise.inputValue();
    expect(incoming).toContain('9007199254740993');
    expect(incoming).toContain('0.123456789012345678901234');
    const corrected=incoming.replace('9007199254740993','9007199254740995');
    await precise.fill(corrected);
    await first.getByRole('button',{name:'Salva Descrizione'}).click();
    await expect(first.getByRole('textbox',{name:'Descrizione · corretto'})).toHaveValue(corrected);
    await name.fill('Correzione operatore');
  }
  const saved=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/righe'));
  await first.getByRole('button',{name:'Salva Nome'}).click();await saved;
  await expect(page.locator('#edition-status')).toHaveText('Modifica salvata.');
  await expect(first).toContainText('corretto');
  await selects.nth(0).selectOption(csv?'description':'');
  await selects.nth(1).selectOption('name');
  await page.locator('#mapping-preview').click();
  await expect(page.locator('#mapping-apply')).toBeEnabled();
  await page.locator('#mapping-apply').click();
  await expect(page.locator('#edition-status')).toContainText('Mappatura applicata');
  await page.reload();
  await expect(first.getByRole('textbox',{name:/^Nome/})).toHaveValue('Correzione operatore');
  await expect(first.getByLabel('Selezionata')).toBeChecked();
  if (csv) {
    await expectMappings(page,[['Ente','description'],['Alternativa','name'],['Sede','address'],
      ['Orari','schedules'],['Corso','course'],['Ambito','scope'],['Non mappato','']]);
  }
  await first.getByRole('textbox',{name:/^Nome/}).locator('../..').getByRole('button',{name:'Leggi fonte originale'}).first().click();
  await expect(page.locator('#edition-status')).toContainText('Sportello, Città');
  if (csv) {
    await expect(page.locator('#edition-status')).toHaveText('Record 1 · {"column":0} · Sportello, Città');
    console.log('PASS · five Italian suggestions before editing; revised mapping, corrected value and original CSV cell recovered on reopen.');
  }
  await first.getByText('Dati originali').click();
  await expect(first.locator('pre')).toContainText('Due');
  if (!csv) {
    await expect(first.locator('pre')).toContainText('9007199254740993');
    const group=first.getByRole('textbox',{name:/^Descrizione/}).locator('../..');
    await expect(group.getByRole('textbox')).toHaveValue(/9007199254740995/);
    await group.getByRole('button',{name:'Leggi fonte originale'}).click();
    await expect(page.locator('#edition-status')).toContainText('0.123456789012345678901234');
  }
  await expect(first.getByRole('button',{name:'Leggi fonte originale'}).first()).toBeVisible();
  const width=await page.locator('html').evaluate(node=>({viewport:node.ownerDocument.defaultView.innerWidth,content:node.scrollWidth}));
  expect(width.content).toBeLessThanOrEqual(width.viewport);
  await first.scrollIntoViewIfNeeded();
  await page.screenshot({path:'.local/worksheet-'+format+'.png'});
  await first.getByRole('button',{name:'Aggiungi offerta per questo record'}).click();
  await expect(page.locator('#worksheet-rows article')).toHaveCount(2);
  await page.locator('#worksheet-filter').fill('Correzione operatore');
  await expect(page.locator('#worksheet-rows article')).toHaveCount(1);
  if (mode === 'worksheet') return;
  await page.locator('#worksheet-drafts summary').click();
  await page.locator(csv ? '#draft-fields [value=name]' : '#draft-fields [value=schedules]').check();
  await page.locator('#draft-public').check();
  await page.locator('#draft-generate').click();
  await expect(page.locator('#draft-status')).toContainText('proposte');
  if (!csv) {
    const reviewed=page.locator('[data-row="'+await first.getAttribute('data-row')+'"]');
    const accept=first.getByRole('button',{name:'Accetta proposta'});
    await expect(accept).toHaveCount(2);
    await accept.first().click();
    await expect(accept).toHaveCount(1);
    const hours=reviewed.getByRole('textbox',{name:/^Orari/});
    const single=JSON.parse(await hours.inputValue());
    expect(single.scope).toBe('course');
    await accept.click();
    await expect(accept).toHaveCount(0);
    await page.reload();
    await expect(hours).toHaveValue(/^\[/);
    const all=JSON.parse(await hours.inputValue());
    expect(all[0]).toEqual(single);
    expect(all.map(item=>item.course).sort()).toEqual(['A1','Pre-A1']);
    const citations=hours.locator('../..').locator('button[data-proposal]');
    await expect(citations).toHaveCount(2);
    for (let i=0; i<2; i++) {
      await citations.nth(i).click();
      await expect(page.locator('#edition-status')).toContainText(' · '+all[i].passage);
    }
  }
}
async function visitor(browser){
  const page=await browser.newPage();
  await page.goto(base+'/contribuisci');
  await page.locator('#visitor-source').fill('Nome: Centro Città\nOfferta: Consulenza');
  await page.locator('#visitor-source-ref').fill('Bollettino di prova');
  await page.locator('#visitor-file').setInputFiles({name:'fonte.txt',mimeType:'text/plain',buffer:Buffer.from('Allegato privato di prova')});
  await page.locator('#visitor-attested').check();
  await page.locator('#visitor-generate').click();
  const buttons=page.locator('#visitor-candidates button');
  await expect(buttons).toHaveCount(2);
  await buttons.nth(0).click();await buttons.nth(1).click();
  await expect(page.locator('[name=name]')).toHaveValue('Centro Città');
  await page.locator('[name=offer]').fill('Correzione scelta');
  await page.locator('button[type=submit]').click();
  await expect(page.locator('body')).toContainText('ricevuto la proposta');
  await page.goto(base+'/_fixture/access');
  await page.goto(base+'/moderazione/coda');
  await page.locator('a[href^="/moderazione/contributo/"]').first().click();
  await expect(page.getByText('Passaggi scelti dal visitatore')).toBeVisible();
  await expect(page.locator('q')).toHaveText('Nome: Centro Città');
  await expect(page.locator('li').filter({has:page.locator('q')})).toContainText('Bollettino di prova');
  const file=page.locator('a[href*="/allegato/"]');
  const downloading=page.waitForEvent('download');
  await file.click();
  const stream=await (await downloading).createReadStream();
  const chunks=[];
  for await (const chunk of stream) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString()).toBe('Allegato privato di prova');
  await page.close();
}
(async()=>{
  const browser=await chromium.launch();
  try {
    if (mode !== 'worksheet') await visitor(browser);
    if (mode === 'visitor') { console.log('PASS · anonymous visitor draft'); return; }
    const page=await browser.newPage();
    page.on('console',m=>{if(m.type()==='error') console.error('Browser:',m.text());});
    page.on('requestfailed',r=>console.error('Request failed:',new URL(r.url()).pathname,r.failure()?.errorText));
    page.on('pageerror',e=>console.error('Page error:',e.message));
    try {
      for(const format of ['csv','json']) { console.log('Checking '+format); await worksheet(page,format); }
      await ambiguousCsv(page);
    } catch (error) {
      console.error('Worksheet status:',await page.locator('#edition-status').textContent());
      throw error;
    }
    console.log('PASS · visitor draft and CSV/JSON normal worksheet journeys');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
