const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const root=path.resolve(process.env.APP_DIR || 'app')
const server=http.createServer((request,response)=>{
  const filename=request.url==='/'?'index.html':request.url.slice(1)
  if (filename.startsWith('pictures/')) {
    response.setHeader('content-type','image/webp')
    return response.end(fs.readFileSync(path.join(root,'covers.webp')))
  }
  if (!/^[a-z]+\.(html|js|css|webp)$/.test(filename)) {response.writeHead(404);return response.end()}
  response.setHeader('content-type',({'html':'text/html','js':'text/javascript','css':'text/css','webp':'image/webp'})[filename.split('.')[1]])
  response.end(fs.readFileSync(path.join(root,filename)))
})
async function test(){
  fs.mkdirSync('artifacts',{recursive:true})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/chromium'})
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'fr-FR'})
    const faults=[]
    p.on('pageerror',err=>faults.push(err.message))
    p.setDefaultTimeout(5000)
    await p.addInitScript(()=>{
      window.testLog=[]
      window.addEventListener('DOMContentLoaded',()=>{
        const pipe=new MessageChannel()
        pipe.port1.onmessage=event=>{
          const {id,op,body}=JSON.parse(event.data)
          window.testLog.push({op,body})
          const reply=(value,error)=>pipe.port1.postMessage(JSON.stringify({id,value,error}))
          if(op==='status')return reply({saved:!!localStorage.mock})
          if(op==='key'){localStorage.mock='true';return reply({saved:true})}
          if(op==='credits')return reply({balance:4.7})
          if(op==='image')return reply({file:'0e2b4177-f5ad-452b-87c1-8c37cebc133c.png'})
          if(op==='chat'){
            const system=body.messages[0].content
            if(system.includes('art director'))return reply({text:'{"prompt":"A passenger."}'})
            if(system.includes('maintain the memory'))return reply({text:JSON.stringify({summary:'Alma a confié un billet.',cast:[],threads:[]})})
            return reply({text:JSON.stringify({title:'Arrivée',lines:[{speaker:'Alma',text:'Voici le billet.'}],endScene:true,nextTitle:'Le wagon'})})
          }
          reply({})
        }
        window.dispatchEvent(new MessageEvent('message',{data:'domolia',ports:[pipe.port2]}))
      })
    })
    await p.goto('http://127.0.0.1:'+server.address().port)
    const click=op=>p.locator('[data-act="'+op+'"]').first().click()
    const shot=async label=>{
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.scroll')].every(e=>e.scrollWidth<=e.clientWidth+1)),true)
      await p.screenshot({path:'artifacts/'+label+'.png'})
    }
    await p.locator('.poster').waitFor()
    await shot('01-home')
    await click('settings');await click('key');await p.getByText(/Clé valide/).waitFor()
    await click('home');await click('sample:rail')
    await p.locator('#draft').waitFor()
    await shot('02-chat')
    const press=async()=>{
      const b=await p.locator('.cast .bubble').first().boundingBox()
      await p.mouse.move(b.x+20,b.y+12);await p.mouse.down()
      await p.locator('#sheet[open]').waitFor()
      await p.mouse.up()
    }
    await press();await click('profile')
    await p.locator('#appearance').fill('Long manteau vert')
    await shot('03-profile')
    await p.locator('#profileForm button').click()
    await click('rhythm');await p.locator('#pace').fill('4');await click('pace')
    await press();await click('illustrate')
    await p.locator('.picture').waitFor()
    await p.locator('#draft').fill('Je tends la main.')
    await p.locator('.sendButton').click()
    await p.locator('[data-act="scene:1"]').waitFor()
    const calls=await p.evaluate(()=>window.testLog.filter(x=>x.op==='chat').map(x=>JSON.stringify(x.body)))
    assert.equal(calls.length,3)
    assert.ok(calls[0].includes('Long manteau vert'))
    assert.ok(calls[1].includes('550 words'))
    await click('journal')
    await p.locator('#notes').fill('Promesse au quai.')
    await click('pin')
    await p.reload()
    await p.locator('.poster').click()
    await p.getByText('Voici le billet.').waitFor()
    await click('home')
    await p.setViewportSize({width:320,height:650})
    await click('create')
    await p.locator('#title').fill('Le phare <img src=x>')
    await p.locator('#premise').fill('Un signal dans la brume.')
    await p.locator('#edit button[type=submit]').click()
    await p.locator('.details').waitFor()
    await shot('04-compact')
    assert.equal(await p.locator('.details img').count(),0)
    assert.deepEqual(faults,[])
    console.log('Mobile provider handshake, chat, long press, profiles, illustration, recap, reload and editor passed.')
  } finally {await browser.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>server.close())
