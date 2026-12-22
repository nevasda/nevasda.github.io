import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const url = 'http://127.0.0.1:4182'
await mkdir('screenshots', {recursive:true})
const browser = await chromium.launch({executablePath:execFileSync('which',['google-chrome'],{encoding:'utf8'}).trim()})
const bad = []
try {
  for (const locale of ['en','de']) {
    const page = await browser.newPage({ reducedMotion:'reduce' })
    page.setDefaultTimeout(12000)
    page.on('pageerror', e => bad.push(e.message))
    page.on('response', r => { if(r.status()>=400) bad.push(r.url()) })
    await page.goto(url + (locale==='en'?'/':'/de/'),{waitUntil:'networkidle'})
    assert.equal(await page.locator('html').getAttribute('lang'),locale)
    assert.equal(await page.locator('h1').count(),1)
    assert.equal(await page.locator('#products article').count(),3)
    assert.equal(await page.locator('#games article').count(),6)
    assert.equal(await page.locator('#expertise .skill').count(),6)
    assert.equal(await page.locator('a[download]').count(),4)
    assert.equal(await page.locator('.langs a:visible').count(),2)
    for (const link of await page.locator('a[download]').all()) {
      const file = await link.getAttribute('download')
      const pending = page.waitForEvent('download')
      await link.click()
      const dl = await pending
      assert.equal(dl.suggestedFilename(),file)
      const pdf = await readFile(await dl.path())
      assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
      assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,3)
    }
    for (const summary of await page.locator('summary').all()) await summary.click()
    assert.equal(await page.locator('details[open]').count(),3)
    const assets = await page.evaluate(async () => {
      const images = Array.from(document.images)
      for (const i of images) i.loading = 'eager'
      await Promise.all(images.map(i=>i.decode()))
      const local = [...document.querySelectorAll('a[href^="#"]')]
      return [images.length,images.every(i=>i.naturalWidth>0),local.every(a=>document.getElementById(a.hash.slice(1)))]
    })
    console.log(locale, 'images and navigation', assets)
    assert(assets[0]>=12 && assets[1] && assets[2])
    for(const width of [320,375,390,430,680,768,1024,1440]){
      await page.setViewportSize({width,height:width<680?844:1000})
      await page.evaluate(()=>document.fonts.ready)
      const problems = await page.evaluate(() => {
        const failed = []
        if(document.documentElement.scrollWidth>innerWidth+1) failed.push('page')
        for (const el of document.querySelectorAll('h1,h2,.role,.copy,.links,.skill,.game,.profiles,.study,.lead,.download,.body')) {
          if(el.scrollWidth>el.clientWidth+2) failed.push(el.className||el.tagName)
        }
        const phones=[...document.querySelectorAll('.fan .ph')].map(e=>e.getBoundingClientRect())
        const anchors=[...document.querySelectorAll('.fan a')]
        if(anchors.map(a=>a.hash).join(',')!=='#ski,#tasma,#yogurt,#coffee')failed.push('hero order')
        if(phones.some((b,i)=>i>0&&phones[i-1].x>=b.x))failed.push('hero layout')
        if(phones.some(b=>b.left<0||b.right>innerWidth||b.width<50))failed.push('phone')
        return failed
      })
      if(locale==='en' && [390,1440].includes(width)){
        await page.locator('.fan').scrollIntoViewIfNeeded()
        const frame=await page.locator('.fan').boundingBox()
        console.log('FRAME'+width,(await page.screenshot({clip:{x:frame.x-8,y:frame.y-12,width:frame.width+16,height:frame.height+32},type:'jpeg',quality:81})).toString('base64'))
      }
      if(problems.length) bad.push([locale,width,problems])
      console.log(locale,width,problems.length?'check '+problems.join(','):'OK')
      if([390,1440].includes(width)) await page.screenshot({path:'screenshots/'+locale+'-'+width+'.png',fullPage:true})
    }
    await page.locator('.langs a:not([aria-current])').click()
    await page.waitForLoadState('domcontentloaded')
    assert.notEqual(await page.locator('html').getAttribute('lang'),locale)
    await page.close()
  }
  assert.deepEqual(bad,[])
} finally { await browser.close() }
