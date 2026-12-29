import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium,webkit}=require(process.argv[2]?resolve(process.argv[2]):'playwright-core');
const browser=process.argv.includes("--webkit")?await webkit.launch():await chromium.launch(process.argv.includes('--chrome')?{channel:'chrome'}:{});
const errors=[];
try{
for(const lang of ['zh','en']){
  const page=await browser.newPage({viewport:{width:375,height:812},acceptDownloads:true,offline:true});
  page.setDefaultTimeout(3000);
  page.on('pageerror',err=>{errors.push(err.message);console.log(err);});
  await page.goto(new URL('./index.html?lang='+lang,import.meta.url).href);
  const read=id=>page.locator('#'+id).textContent(), click=id=>page.locator('#'+id).click();
  console.log((await page.locator('body').innerText()).slice(0,780));
  if(process.argv.includes('--preview'))await page.screenshot({path:fileURLToPath(new URL('preview-'+lang+'.png',import.meta.url))});
  assert.match(await read('suggest'),/09:55/);
  assert.match(await read('outcome'),/09:59/);
  await click('snapshot');await click('early');
  assert.match(await read('suggest'),/09:52/);assert.match(await read('outcome'),/10:02/);
  await click('late');assert.match(await read('suggest'),/09:50/);
  assert.match(await read('outcome'),/10:04/);
  assert.match(await read('comparison'),/09:55/);
  await click('west');await click('east');
  assert.match(await read('suggest'),/没有|No mapped/);
  assert.equal(await page.isChecked('#stepFree'),true);
  await click('west');await click('east');
  await click('late');await page.reload();assert.match(await read('suggest'),/09:50/);
  await page.locator('#memo summary').click();await page.fill('#note','Verify the east lift');await page.reload();
  assert.equal(await page.inputValue('#note'),'Verify the east lift');
  await page.locator('#plans summary').click();
  await click('editor');
  const frame=page.frameLocator('#drawingFrame');
  await frame.locator('#apply').waitFor();
  assert.equal(await frame.locator('html').getAttribute('lang'),lang==='zh'?'zh-CN':'en');
  const pad=frame.locator('#pad');await pad.focus();await pad.press('Enter');
  await frame.locator('#back').click();
  await page.locator('#drawingDialog').waitFor({state:'hidden'});
  assert.match(await read('suggest'),/09:50/);
  await click('editor');
  assert.equal(await frame.locator('#pins button').count(),1);
  await pad.focus();await pad.press('Shift+ArrowRight');await pad.press('Enter');
  await frame.locator('#apply').click();
  await page.locator('#drawingDialog').waitFor({state:'hidden'});
  assert.match(await read('source'),/我画的地图|My drawing/);
  await click('undoMap');assert.match(await read('suggest'),/09:50/);
  const get=async id=>{
    const [dl]=await Promise.all([page.waitForEvent('download'),click(id)]);
    return JSON.parse(readFileSync(await dl.path(),'utf8'));
  };
  const original=await get('download');
  const sample=fileURLToPath(new URL('../docs/two-ways.json',import.meta.url));
  await page.setInputFiles('#load',sample);
  await page.waitForFunction(()=>document.getElementById('source').textContent==='two-ways.json');
  assert.match(await read('suggest'),/09:58/);
  await click('late');assert.match(await read('suggest'),/没有|No mapped/);
  await click('normal');await click('stepFree');assert.match(await read('suggest'),/09:59/);
  await page.locator('#trial summary').click();await click('timer');await click('timer');
  await page.fill('#errors','1');await click('record');
  const walks=(await get('exportTrials')).walks;assert.equal(walks.length,1);assert.equal(walks[0].errors,1);
  await page.setInputFiles('#load',{name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original))});
  await page.waitForFunction(()=>document.getElementById('suggest').textContent.includes('09:50'));
  for(const width of [320,375,750,1200]){
    await page.setViewportSize({width,height:850});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width);
  }
  await page.close();console.log(lang+' passed');
}
assert.deepEqual(errors,[]);
}finally{await browser.close();}
