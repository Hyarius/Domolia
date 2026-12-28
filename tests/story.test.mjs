import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from '../app/story.js'
import { blank, initial, validate } from '../app/library.js'
const template={...blank(),title:'Fixture',genre:'Mystery',premise:'A station',hero:'Passenger',direction:'Listen',
  people:[{name:'Alma',appearance:'Red',personality:'Quiet',history:'Driver',voice:'Calm'}]}
const start=()=>{
  const run=engine.begin(template)
  engine.applyTurn(run,'',{title:'Quai',lines:[{speaker:'Narrateur',text:'Sur le quai.'},{speaker:'Alma',text:'Bonjour.'}],endScene:false})
  return run
}
const beat = {title:'Quai',lines:[{speaker:'Alma',text:'Code 9943.'}],endScene:true,nextTitle:'À bord'}
const memory={summary:'Un accord.',cast:[{name:'Alma',appearance:'Bleu',state:'Prudente'}],threads:['Retrouver Lucie']}
const body=req=>JSON.parse(req.messages[1].content)
const latest=req=>JSON.parse(req.messages.at(-1).content)

test('each rhythm changes the actual request and preserves player agency',()=>{
  const run=start()
  const prompts=engine.rhythms.map((_,i)=>{
    run.pace=i
    return engine.narratorRequest(run,'Mon geste','deepseek').messages[0].content
  })
  assert.equal(new Set(prompts).size,5)
  assert.ok(prompts.every(p=>p.includes('only the player')))
  assert.match(prompts[0],/50 words/)
  assert.match(prompts[4],/550 words/)
})

test('narration, recap and director requests stream JSON instead of waiting for one complete response',()=>{
  const run=start(), current=engine.last(run)
  const requests=[
    engine.narratorRequest(run,'','deepseek'),
    engine.recapRequest(run,'deepseek'),
    engine.directorRequest(run,current,current.lines[1].id,'deepseek')
  ]
  for (const request of requests) {
    assert.equal(request.stream,true)
    assert.equal(request.response_format.type,'json_object')
  }
})
test('a failed summary preserves the last turn and can be retried without replay',()=>{
  const run=start()
  engine.applyTurn(run,'Ma réponse',engine.readTurn(JSON.stringify(beat)))
  const before=JSON.stringify(run)
  assert.throws(()=>engine.finishScene(run,'{}'))
  assert.equal(JSON.stringify(run),before)
  assert.equal(latest(engine.narratorRequest(run,'Encore ?','test')).action,'Encore ?')
  assert.equal(body(engine.recapRequest(run,'test')).scene.at(-1).text,'Code 9943.')
  engine.finishScene(run,JSON.stringify(memory))
  assert.equal(run.scenes.length,2)
  assert.equal(run.pending,false)
  assert.deepEqual(body(engine.narratorRequest(run,'','test')).continuity,memory)
  assert.ok(!JSON.stringify(engine.narratorRequest(run,'','test')).includes('9943'))
  assert.throws(()=>engine.finishScene(run,JSON.stringify(memory)))
})
test('pinned facts and edited profiles outrank AI memory, old snapshots stay independent',()=>{
  const r=start()
  r.notes='Toujours garder le code 9943.'
  engine.editProfile(r,'Alma',{appearance:'Chapeau noir',personality:'Discrète',history:'Médecin',voice:'Murmure'})
  engine.applyTurn(r,'',beat)
  engine.finishScene(r,JSON.stringify(memory))
  const request=body(engine.narratorRequest(r,'','test'))
  assert.equal(request.continuity.cast[0].appearance,'Chapeau noir')
  assert.equal(request.characterOverrides[0].history,'Médecin')
  assert.equal(request.pinnedFacts,r.notes)
  assert.equal(engine.profileFor(r,'ALMA').voice,'Murmure')
  assert.equal(r.scenes[0].memory.cast.length,0)
  assert.equal(start().profiles.length,0)
  assert.throws(()=>engine.editProfile(r,'Narrateur',{}))
})
test('image composition includes the anchored scene only and respects visual overrides',()=>{
  const r=start(), first=r.scenes[0]
  engine.editProfile(r,'Alma',{appearance:'Écharpe violette',personality:'',history:'',voice:''})
  engine.applyTurn(r,'La montre',beat)
  engine.finishScene(r,JSON.stringify(memory))
  engine.applyTurn(r,'Scène suivante',{...beat,endScene:false,lines:[{speaker:'Nadir',text:'Future event'}]})
  const prompt=body(engine.directorRequest(r,first,first.lines[1].id,'test'))
  assert.equal(prompt.focusLineIndex,1)
  assert.equal(prompt.appearanceOverrides[0].appearance,'Écharpe violette')
  assert.equal(prompt.scene.at(-1).text,'Code 9943.')
  assert.ok(!JSON.stringify(prompt).includes('Future event'))
  assert.throws(()=>engine.directorRequest(r,first,'unknown','test'))
  const image=engine.pictureRequest('{"prompt":"A steam train."}','chroma',false)
  assert.equal(image.n,1)
  assert.equal(image.response_format,'b64_json')
})
test('context growth triggers a checkpoint without forcing a location change',()=>{
  const r=start()
  const lines=Array(5).fill({speaker:'Alma',text:'a'.repeat(2900)})
  for(let i=0;i<4;i++)engine.applyTurn(r,'',{...beat,endScene:false,lines})
  assert.ok(r.pending)
  assert.equal(body(engine.recapRequest(r,'model')).checkpoint,true)
  assert.equal(engine.last(r).title,engine.last(r).next)
})
test('malformed turns and unsafe picture paths never reach the UI',()=>{
  for (const data of [{},null,{...beat,lines:[]},{...beat,lines:[{speaker:'Moi',text:'Non'}]}, {...beat,endScene:'false'}])
    assert.throws(()=>engine.readTurn(JSON.stringify(data)))
  const db=initial(),run=start()
  db.runs.push(run)
  assert.doesNotThrow(()=>validate(db))
  run.scenes[0].pictures.push({file:'../key',anchor:run.scenes[0].lines[0].id})
  assert.throws(()=>validate(db))
})
test('missing character updates retain previous identities and threads are bounded',()=>{
  const prior=structuredClone(memory)
  const data=engine.readMemory(JSON.stringify({...memory,cast:[]}),prior)
  assert.deepEqual(data.cast,prior.cast)
  assert.throws(()=>engine.readMemory(JSON.stringify({...memory,threads:Array(20).fill('X')}),prior))
})

test('expanded book, turn and memory limits survive round-trips and validation',()=>{
  const spec={...template,brief:'b'.repeat(6000),premise:'p'.repeat(9000),hero:'h'.repeat(4000),
    cast:'c'.repeat(9000),direction:'d'.repeat(4500),
    people:[{name:'Alma',appearance:'a'.repeat(1800),personality:'q'.repeat(1800),history:'s'.repeat(1800),voice:'v'.repeat(1800)}]}
  const file=bookFile(spec), loaded=readBook(file)
  assert.equal(loaded.brief.length,6000)
  assert.equal(loaded.premise.length,9000)
  assert.equal(loaded.people[0].appearance.length,1800)
  assert.throws(()=>readBook({...file,book:{...file.book,brief:'b'.repeat(6001)}}))
  assert.throws(()=>readBook({...file,book:{...file.book,premise:'p'.repeat(9001)}}))
  const run=engine.begin(loaded)
  const turn=engine.readTurn(JSON.stringify({title:'Quai',lines:[{speaker:'Narrateur',text:'x'.repeat(4000)}],
    change:'c'.repeat(500),endScene:false}))
  assert.equal(turn.lines[0].text.length,4000)
  assert.equal(turn.change.length,500)
  assert.throws(()=>engine.readTurn(JSON.stringify({...beat,lines:[{speaker:'Alma',text:'x'.repeat(4001)}]})))
  engine.applyTurn(run,'',turn)
  const large={summary:'m'.repeat(10000),
    cast:Array.from({length:32},(_,i)=>({name:'P'+i,appearance:'a'.repeat(600),state:'s'.repeat(900)})),
    threads:Array.from({length:16},(_,i)=>'t'.repeat(398)+String(i).padStart(2,'0'))}
  engine.finishScene(run,JSON.stringify(large))
  assert.equal(engine.last(run).memory.summary.length,10000)
  assert.equal(engine.last(run).memory.threads.length,16)
  assert.doesNotThrow(()=>validate(JSON.parse(JSON.stringify({...initial(),templates:[loaded],runs:[run]}))))
})

import { bookFile, readBook, generatedBook } from '../app/books.js'
test('generated or imported books round-trip without local IDs, account settings or runs',()=>{
  const spec={...template,adult:true,pace:1,apiKey:'never'}
  const file=bookFile(spec)
  assert.ok(!JSON.stringify(file).includes('never'))
  assert.deepEqual(bookFile(readBook(file)),file)
  const generated=generatedBook(JSON.stringify(file.book),false,4)
  assert.equal(generated.adult,false)
  assert.equal(generated.pace,4)
  const first=engine.begin(generated)
  const second=engine.begin(generated)
  generated.people[0].appearance='Changed after launch'
  assert.notEqual(first.spec.people[0].appearance,generated.people[0].appearance)
  assert.notEqual(first.id,second.id)
  assert.equal(body(engine.narratorRequest(first,'','test')).scenario.people[0].name,'Alma')
})
test('reject invalid book data, duplicate cast names, invalid pace and unsupported versions',()=>{
  const file=bookFile(template)
  assert.throws(()=>readBook({...file,version:52}))
  assert.throws(()=>readBook({...file,book:{...file.book,pace:-1}}))
  assert.throws(()=>generatedBook('{}',false,2))
  assert.throws(()=>readBook({...file,book:{...file.book,people:[{name:'Ada'},{name:'ADA'}]}}))
})

test('the longest allowed manual description survives compression and a cold reload',()=>{
  const db=initial(),run=start()
  db.runs.push(run)
  const appearance='x'.repeat(1800)
  engine.editProfile(run,'Alma',{appearance,personality:'',history:'',voice:''})
  engine.applyTurn(run,'',beat)
  engine.finishScene(run,JSON.stringify(memory))
  const restored=validate(JSON.parse(JSON.stringify(db)))
  assert.equal(engine.last(restored.runs[0]).memory.cast[0].appearance,appearance)
})

test('example book is importable and appears in the first narrative context', async()=>{
  const {readFile}=await import('node:fs/promises')
  const book=readBook(JSON.parse(await readFile(new URL('../examples/lighthouse.domolia.json',import.meta.url))))
  const req=engine.narratorRequest(engine.begin(book),'','deepseek')
  assert.equal(body(req).scenario.people[0].name,'Margot')
  assert.equal(body(req).instruction,'Open this scene')
  assert.equal(req.response_format.type,'json_object')
})

test('a new library contains no bundled titles and accepts previous saves without a brief',()=>{
  const db=initial()
  assert.deepEqual(db.templates,[])
  assert.deepEqual(db.runs,[])
  const {brief,...legacy}={...template,art:1}
  const restored=readBook({format:'domolia.book',version:1,book:legacy})
  assert.equal(restored.brief,'')
  assert.equal(Object.hasOwn(bookFile(restored).book,'art'),false)
  db.templates.push(legacy)
  db.runs.push(engine.begin(legacy))
  assert.doesNotThrow(()=>validate(db))
  assert.equal(body(engine.narratorRequest(db.runs[0],'','test')).originalBrief,'')
  db.templates[0].brief='x'.repeat(6001)
  assert.throws(()=>validate(db))
})

test('reader brief survives a misleading book, export, compression, corrections and reload',()=>{
  const original='Les trains sont rares parce que les rails gèlent. Aucune enquête.'
  const proposed={...template,brief:'Discard this',premise:'A secret strike stops the trains.',pace:4,adult:true}
  const book=generatedBook(JSON.stringify(proposed),false,0,original)
  assert.equal(book.brief,original)
  assert.equal(book.pace,0)
  assert.equal(book.adult,false)
  const run=engine.begin(readBook(bookFile(book)))
  const first=engine.narratorRequest(run,'Je rentre à pied.','test')
  assert.equal(body(first).originalBrief,original)
  assert.equal(body(first).action,'Je rentre à pied.')
  assert.equal(body(first).scenario.genre,template.genre)
  assert.match(first.messages[0].content,/Respond to the latest action FIRST/)
  engine.applyTurn(run,'Je rentre à pied.',beat)
  assert.equal(body(engine.recapRequest(run,'test')).originalBrief,original)
  engine.finishScene(run,JSON.stringify({...memory,summary:'Une grève.'}))
  const db=validate(JSON.parse(JSON.stringify({...initial(),templates:[book],runs:[run]})))
  assert.equal(body(engine.narratorRequest(db.runs[0],'','test')).originalBrief,original)
  db.runs[0].spec.brief='Les rails ont dégelé.'
  assert.equal(body(engine.narratorRequest(db.runs[0],'','test')).originalBrief,'Les rails ont dégelé.')
  assert.equal(db.templates[0].brief,original)
  assert.throws(()=>generatedBook(JSON.stringify(proposed),false,0,'x'.repeat(6001)))
})

test('author accepts a deliberately solitary opening without invented supporting characters',()=>{
  const book=generatedBook(JSON.stringify({...template,people:[]}),false,2,'Je suis seul.')
  assert.deepEqual(book.people,[])
  assert.equal(engine.last(engine.begin(book)).lines.length,0)
})

test('Continue follows through, direct input takes priority, and changes stay bounded',()=>{
  const run=start()
  const request=()=>latest(engine.narratorRequest(run,'','test'))
  assert.equal(request().instruction,'Continue')
  const changes=['Un départ','Un retard','Une panne','Une réparation','Un contrôle','Une surprise','Un retard']
  for (const change of changes) {
    engine.applyTurn(run,'',engine.readTurn(JSON.stringify({...beat,endScene:false,change})))
    assert.equal(request().instruction,'Follow through on the ongoing action')
  }
  assert.deepEqual(request().recentProgress,{continues:7,changes:changes.slice(-6)})
  const reply=latest(engine.narratorRequest(run,'Non merci.','test'))
  assert.equal(reply.instruction,'Respond directly to the player')
  assert.equal(reply.action,'Non merci.')
  engine.applyTurn(run,reply.action,engine.readTurn(JSON.stringify({...beat,endScene:false,change:'x'.repeat(501)})))
  assert.equal(request().instruction,'Continue')
  assert.equal(request().recentProgress.continues,0)
  assert.equal(request().recentProgress.changes.length,6)
  assert.doesNotThrow(()=>validate({...initial(),runs:[run]}))
  engine.last(run).progress.changes.push('overflow')
  assert.throws(()=>validate({...initial(),runs:[run]}))
})

test('technical cuts carry the immediate action, real scene breaks start from the recap',()=>{
  const run=start()
  const lines=Array(15).fill({speaker:'Narrateur',text:'a'.repeat(3800)})
  engine.applyTurn(run,'',{...beat,lines,endScene:false,change:'Porte ouverte.'})
  engine.finishScene(run,JSON.stringify(memory))
  const request=()=>body(engine.narratorRequest(run,'','test'))
  assert.equal(request().instruction,'Resume the interrupted moment')
  assert.deepEqual(request().recentProgress.changes,['Porte ouverte.'])
  assert.equal(request().scene,undefined)
  assert.equal(request().resumeAfter.at(-1).text,'a'.repeat(1200))
  assert.equal(engine.narratorRequest(run,'','test').messages.length,2)
  engine.applyTurn(run,'',beat)
  engine.finishScene(run,JSON.stringify(memory))
  assert.equal(request().instruction,'Open the next scene from the consequences')
  assert.equal(request().recentProgress,undefined)
})

import { styles, visualStyle, compose } from '../app/art.js'
test('the chosen style reaches both image stages without altering the book or forcing the default',()=>{
  const run=start(), selected=engine.last(run), anchor=selected.lines[1].id
  for (const preset of Object.keys(styles)) {
    const art={preset,details:'Ombres indigo'}
    const director=body(engine.directorRequest(run,selected,anchor,'writer',art))
    assert.equal(director.focus.text,'Bonjour.')
    assert.equal(director.visualStyle,visualStyle(art))
    const image=engine.pictureRequest('{"shot":"Low angle.","prompt":"A passenger."}','painter',false,art)
    assert.equal(image.model,'painter')
    assert.ok(image.prompt.startsWith(director.visualStyle))
    assert.match(image.prompt,/Ombres indigo.*Low angle.*A passenger/)
    if (preset!=='ink') assert.doesNotMatch(image.prompt,/Graphic novel/)
  }
  const db={...initial(),runs:[run],art:{preset:'custom',details:'B'.repeat(320)}}
  const oversized=engine.illustrationPlan(JSON.stringify({shot:'a'.repeat(200),prompt:'C'.repeat(1250)}),'test',true,db.art)
  assert.equal(oversized.payload,null)
  assert.equal(oversized.reference.description.length,1250)
  const image=engine.pictureRequest(JSON.stringify({shot:'a'.repeat(200),prompt:'C'.repeat(650)}),'test',true,db.art)
  assert.ok(image.prompt.length<=1500)
  assert.ok(image.prompt.startsWith(db.art.details))
  assert.deepEqual(validate(JSON.parse(JSON.stringify(db))).art,db.art)
  assert.ok(!JSON.stringify(bookFile(run.spec)).includes(db.art.details))
  for (const art of [null,{preset:'custom',details:' '},{preset:'bad',details:''},{preset:'ink',details:'x'.repeat(321)}])
    assert.throws(()=>validate({...db,art}))
  delete db.art
  assert.doesNotThrow(()=>validate(db))
  assert.match(visualStyle(db.art),/Graphic novel/)
})

test('visual continuity uses earlier references only, scoped to this playthrough',()=>{
  const run=start(), first=engine.last(run)
  const plan=engine.illustrationPlan(JSON.stringify({shot:'Close up',prompt:'An old ticket.',
    identities:[{name:'Alma',look:'Grey curls',hidden:'ignored'}]}),'test',false)
  const picture={anchor:first.lines[1].id,file:engine.newId()+'.png',...plan.reference}
  first.pictures.push(picture)
  const query=(scene,i)=>body(engine.directorRequest(run,scene,scene.lines[i].id,'test'))
  assert.deepEqual(query(first,0).earlierReferences,[])
  assert.deepEqual(query(first,1).avoidFraming,['Close up'])
  engine.applyTurn(run,'',beat)
  engine.finishScene(run,JSON.stringify(memory))
  engine.applyTurn(run,'',{...beat,endScene:false})
  const next=engine.last(run)
  assert.deepEqual(query(next,0).earlierReferences,[{name:'Alma',traits:'Grey curls'}])
  assert.deepEqual(query(next,0).avoidFraming,[])
  next.pictures.push({...picture,anchor:next.lines[0].id,identities:[{name:'Alma',look:'Future haircut, wearing a purple coat'}]})
  assert.ok(!JSON.stringify(query(first,1)).includes('Future haircut'))
  const later=query(next,0)
  assert.deepEqual(later.earlierReferences.find(p=>p.name==='Alma'),{name:'Alma',traits:'Future haircut'})
  assert.ok(later.avoidFraming.includes('Close up'))
  assert.doesNotThrow(()=>validate({...initial(),runs:[run]}))
  picture.identities[0].look='x'.repeat(161)
  assert.throws(()=>validate({...initial(),runs:[run]}))
})

test('earlier outfits cannot leak into a later focus line and placeholder schema text is rejected',()=>{
  const run=start(), selected=engine.last(run)
  selected.lines=[
    ...selected.lines,
    {id:'focus',role:'story',speaker:'Narrateur',text:'Elea ouvre son manteau, rien dessous, elle pose les mains sur le mur.'}
  ]
  selected.pictures.push({anchor:selected.lines[0].id,file:'old.png',
    shot:'close-up through fisheye lens, judas view',
    identities:[{name:'Elea',look:'short red wolfcut, petite build, wet hair, wearing only a long black coat fully buttoned'}]})
  const request=engine.directorRequest(run,selected,'focus','writer')
  const input=body(request)
  assert.deepEqual(input.earlierReferences,[{name:'Elea',traits:'short red wolfcut, petite build, wet hair'}])
  assert.deepEqual(input.avoidFraming,['close-up through fisheye lens, judas view'])
  assert.equal(Object.keys(input).at(-1),'focus')
  assert.equal(input.focus.text,selected.lines.at(-1).text)
  assert.match(request.messages[0].content,/NEVER copy them into the current picture/)
  assert.match(request.messages[0].content,/Do not reuse them/)
  assert.throws(()=>engine.illustrationPlan(JSON.stringify({prompt:'name each subject, action, pose, current clothing and setting',
    shot:'close-up',identities:[{name:'Elea',look:'wearing only a long black coat'}]}),'writer',true),/format/)
  const plan=engine.illustrationPlan(JSON.stringify({prompt:'Elea stands naked under an open coat, hands on the wall.',
    shot:'Low angle.',identities:[{name:'Elea',look:'short red wolfcut, wearing only a long black coat fully buttoned'}]}),'writer',true,undefined,run,selected)
  assert.equal(plan.reference.identities[0].look,'short red wolfcut')
  assert.equal(plan.reference.details,'Elea — short red wolfcut')
  assert.doesNotMatch(plan.payload.prompt,/buttoned|judas/i)
})

test('image pipeline separates fast placement and scene verification before rendering',()=>{
  const run=start(), current=engine.last(run), anchor=current.lines[1].id
  const direction={prompt:'Alma offers a ticket.',shot:'Low angle.',continuity:'Platform.',identities:[{name:'Alma',look:'Green eyes'}]}
  const layoutRequest=engine.layoutRequest(run,current,anchor,direction,'writer')
  assert.equal(layoutRequest.stream,true)
  assert.equal(layoutRequest.max_tokens,640)
  assert.equal(layoutRequest.temperature,0.1)
  assert.match(layoutRequest.messages[0].content,/storyboard layout assistant/)
  assert.deepEqual(body(layoutRequest).direction,direction)
  assert.deepEqual(body(layoutRequest).focus,{speaker:'Alma',text:'Bonjour.'})
  const layout={camera:'Medium shot.',focus:'The ticket.',placements:[{subject:'Alma',position:'right foreground',pose:'offers',facing:'player'}]}
  assert.equal(engine.readLayout(layout).placements[0].subject,'Alma')
  assert.throws(()=>engine.readLayout({camera:'x',focus:'y',placements:[{subject:'',position:'z'}]}),/format/)
  assert.throws(()=>engine.layoutRequest(run,current,'unknown',direction,'writer'),/anchor/)
  const verify=engine.verifyRequest(run,current,anchor,direction,layout,'writer',{preset:'anime',details:''})
  assert.equal(verify.stream,true)
  assert.equal(verify.max_tokens,3072)
  assert.match(verify.messages[0].content,/verify and finalize an illustration/)
  assert.match(verify.messages[0].content,/Merge layout camera/)
  const input=body(verify)
  assert.deepEqual(input.direction,direction)
  assert.equal(input.layout.camera,'Medium shot.')
  assert.equal(input.focus.text,'Bonjour.')
  assert.throws(()=>engine.verifyRequest(run,current,'unknown',direction,layout,'writer'),/anchor/)
  assert.equal(engine.readDirection(direction).prompt,'Alma offers a ticket.')
  assert.throws(()=>engine.readDirection({prompt:'   '}),/format/)
})

test('adult hentai style is explicit, non-photorealistic and remains consenting adults only',()=>{
  const run=start()
  run.spec.adult=true
  const art={preset:'hentai',details:'Red lace, candlelight'}
  const image=engine.pictureRequest(JSON.stringify({prompt:'Alma kneels on the bed, nude, blushing.',shot:'Close-up.'}),'painter',true,art)
  assert.match(image.prompt,/Hentai anime illustration/)
  assert.match(image.prompt,/explicit uncensored hentai style/)
  assert.match(image.prompt,/non-photorealistic illustration/)
  assert.match(image.prompt,/Consenting fictional adults 18\+ only/)
  assert.match(image.prompt,/no censor bars, mosaic/)
  const director=engine.directorRequest(run,engine.last(run),engine.last(run).lines[1].id,'writer',art).messages[0].content
  assert.match(director,/Render established desire, intimacy, nudity or exposure sensually/)
  assert.match(director,/explicitly establishes partial or full nudity/)
  const general=engine.pictureRequest(JSON.stringify({prompt:'Alma waves.'}),'painter',false,art)
  assert.match(general.prompt,/General audience, fully clothed/)
  assert.doesNotMatch(general.prompt,/censor bars/)
})

test('anime image models receive their recommended quality trigger prefixes',()=>{
  const data={prompt:'Alma smiles.',shot:'Close-up.'}
  const wai=compose(data,'wai-illustrious',false,{preset:'hentai',details:''})
  assert.match(wai.payload.prompt,/^masterpiece, best quality, Hentai anime illustration/)
  const pony=compose(data,'pony-diffusion-v6',false,{preset:'anime',details:''})
  assert.match(pony.payload.prompt,/^score_9, score_8_up, score_7_up, Hand-drawn anime frame/)
  const noobai=compose(data,'noobai-xl',false,{preset:'hentai',details:''})
  assert.match(noobai.payload.prompt,/^masterpiece, best quality, /)
  const plain=compose(data,'chroma',false,{preset:'anime',details:''})
  assert.doesNotMatch(plain.payload.prompt,/^(?:masterpiece|score_9)/)
})

test('director has a separate completion budget at all reading speeds',()=>{
  const run=start(), selected=engine.last(run), anchor=selected.lines[1].id
  for (const pace of engine.rhythms.keys()) {
    run.pace=pace
    const director=engine.directorRequest(run,selected,anchor,'deepseek')
    assert.equal(director.max_tokens,4096)
    assert.equal(director.model,'deepseek')
    assert.equal(body(director).focus.text,'Bonjour.')
  }
  assert.throws(()=>engine.illustrationPlan('{"prompt":"partial', 'chroma',false),/format/)
  assert.throws(()=>engine.illustrationPlan('{"prompt":"  "}', 'chroma',false),/format/)
})

test('long complete art direction is bounded at the image boundary with intact Unicode',()=>{
  const raw=JSON.stringify({shot:'Wide shot.',prompt:'A train crosses the bridge. '+'🌉'.repeat(1600)})
  const plan=engine.illustrationPlan(raw,'chroma',false)
  assert.equal(plan.payload,null)
  assert.equal(plan.reference.description,JSON.parse(raw).prompt)
  assert.throws(()=>engine.pictureRequest(raw,'chroma',false),/size/)
  const prompt=[...plan.reference.description].slice(0,-plan.overflow).join('')
  const payload=engine.pictureRequest(JSON.stringify({shot:plan.reference.shot,prompt}),'chroma',false)
  assert.equal([...payload.prompt].length,1500)
  assert.equal(payload.prompt.isWellFormed(),true)
  assert.match(payload.prompt,/fully clothed.*Wide shot.*train crosses the bridge/)
  assert.equal(payload.n,1)
  assert.equal(payload.model,'chroma')
  assert.equal(payload.max_tokens,undefined)
})

test('repeated end flags from the opening onward never force a recap or lock the conversation',()=>{
  const run=engine.begin(template)
  for (let i=0;i<8;i++) {
    const input=i?'Réponse '+i:''
    const request=engine.narratorRequest(run,input,'test','speech')
    assert.equal(latest(request).action,input || null)
    engine.applyTurn(run,input,beat,'speech')
    assert.equal(run.pending,false)
    assert.equal(run.scenes.length,1)
  }
  assert.equal(engine.last(run).lines.filter(l=>l.role==='player').length,7)
  assert.equal(body(engine.recapRequest(run,'test')).nextTitle,'À bord')
  assert.ok(engine.alternative(run,engine.last(run).lines.at(-1).id))
})

test('old pending and summarized saves accept a direct reply with the last exchange after reload',()=>{
  const run=start()
  engine.applyTurn(run,'Je vous écoute.',beat)
  run.pending=true
  engine.last(run).checkpoint=false
  const reload=r=>validate(JSON.parse(JSON.stringify({...initial(),runs:[r]}))).runs[0]
  const recovered=reload(run)
  engine.updateCheckpoint(recovered)
  assert.equal(recovered.pending,false)
  assert.equal(latest(engine.narratorRequest(recovered,'Merci.','test')).action,'Merci.')
  engine.finishScene(recovered,JSON.stringify(memory))
  const resumed=reload(recovered)
  assert.equal(engine.replyIndex(resumed),0)
  const reply=latest(engine.narratorRequest(resumed,'Le code ?','test','speech'))
  assert.equal(reply.mode,'speech')
  assert.equal(reply.resumeAfter.at(-1).text,'Code 9943.')
  engine.applyTurn(resumed,'Le code ?',beat,'speech')
  assert.equal(engine.replyIndex(resumed),1)
  assert.equal(engine.last(resumed).lines[0].text,'Le code ?')
  assert.deepEqual(resumed.scenes[0].lines,run.scenes[0].lines)
})

test('a technical boundary wins over an end flag and can be skipped without erasing any transcript',()=>{
  const run=start()
  assert.throws(()=>engine.skipCheckpoint(run),/state/)
  const lines=Array(15).fill({speaker:'Alma',text:'a'.repeat(3800)})
  engine.applyTurn(run,'',{...beat,lines})
  assert.equal(run.pending,true)
  const previous=structuredClone(engine.last(run))
  assert.equal(body(engine.recapRequest(run,'test')).checkpoint,true)
  assert.throws(()=>engine.finishScene(run,'{}'))
  engine.skipCheckpoint(run)
  assert.deepEqual(run.scenes[0],previous)
  assert.equal(run.pending,false)
  const reply=latest(engine.narratorRequest(run,'Attends.','test','speech'))
  assert.equal(reply.action,'Attends.')
  assert.equal(reply.resumeAfter.length,8)
  assert.equal(reply.sceneTitle,previous.title)
  assert.throws(()=>engine.skipCheckpoint(run),/state/)
})

test('confirmed subjects keep the full book portrait despite a lossy recap and short director response',()=>{
  const run=start(), selected=engine.last(run)
  const look='Petite, cheveux courts, lunettes rondes et une mèche blanche.'
  run.spec.people.push({name:'Léa',appearance:look},{name:'Ilya',appearance:'Absent portrait'})
  selected.memory.cast=[{name:'LÉA',appearance:'Short hair',state:'Private thought'}]
  const request=engine.directorRequest(run,selected,selected.lines[1].id,'writer')
  assert.equal(body(request).appearance.length,0)
  assert.ok(body(request).portraits.some(p=>p.appearance===look))
  assert.match(request.messages[0].content,/relative orientations/)
  const raw=JSON.stringify({prompt:'Léa sits down.',shot:'From above.',continuity:'Bench perpendicular to the tracks.',
    identities:[{name:'LE\u0301A',look:'Short hair'},{name:'Léa',look:'Duplicate'},null]})
  const plan=engine.illustrationPlan(raw,'painter',false,undefined,run,selected)
  assert.equal(plan.reference.details,'Bench perpendicular to the tracks.\nLéa — '+look)
  assert.ok(plan.payload.prompt.endsWith(plan.reference.details))
  assert.doesNotMatch(plan.payload.prompt,/Private thought|Absent portrait|Short hair|Duplicate|Driver|Bonjour/)
})

test('only visible appearance overrides reach the image and manual edits can remove them',()=>{
  const run=start(), selected=engine.last(run)
  engine.editProfile(run,'Alma',{appearance:'Tresse blanche',personality:'Quiet',history:'Driver',voice:'Calm'})
  const frame=JSON.stringify({prompt:'Alma waves.',identities:[{name:'ALMA',look:'Red'}]})
  const plan=engine.illustrationPlan(frame,'painter',false,undefined,run,selected)
  assert.match(plan.payload.prompt,/Alma — Tresse blanche/)
  assert.doesNotMatch(plan.payload.prompt,/Red|Quiet|Driver|Calm/)
  const empty=engine.illustrationPlan('{"prompt":"A ticket on a bench."}','painter',false,undefined,run,selected)
  assert.equal(empty.reference.details,'')
  assert.doesNotMatch(empty.payload.prompt,/Alma|Tresse blanche/)
})

test('long framing and oversized visual notes survive intact for review',()=>{
  const shot='Wide shot. '.repeat(22).trim()
  const details='Left corner. '.repeat(115).trim()
  const plan=engine.illustrationPlan(JSON.stringify({prompt:'A clock.',shot,continuity:details}),'painter',false)
  assert.equal(plan.reference.shot,shot)
  assert.equal(plan.reference.details,details)
  assert.ok(plan.overflow>0)
  assert.equal(plan.payload,null)
})
