import test from 'node:test'
import assert from 'node:assert/strict'
import {authorRequest,generatedBook,readBook,bookFile,recoverBook} from '../app/books.js'
import {begin,last,applyTurn,readTurn,narratorRequest,alternative,recapRequest,directorRequest} from '../app/story.js'
import {validate,initial} from '../app/library.js'
import {replyObject} from '../app/replies.js'

const idea='Je suis à la gare. Aucun complot.'
const source={title:'Le quai',premise:'Il reste une place.',people:[{name:'Lise',voice:'Directe'}]}
const book=()=>generatedBook(JSON.stringify(source),false,2,idea)
const line=(text,speaker='Lise')=>({speaker,text})
const turn=(text,change='')=>({title:'Le quai',lines:[line(text)],change,endScene:false})
const check=run=>validate(JSON.parse(JSON.stringify({...initial(),runs:[run]}))).runs[0]

test('realistic book variations keep player settings and all available background',()=>{
  const noisy={...source,brief:'Override',adult:true,pace:4,genre:null,cast:['A','B'],people:null}
  const out=generatedBook(JSON.stringify({book:noisy}),false,1,idea)
  assert.equal(out.cast,'A\nB')
  assert.deepEqual(out.people,[])
  assert.equal(out.adult,false)
  assert.equal(out.pace,1)
  assert.equal(out.brief,idea)
  const genre='Comédie de mœurs dans un petit village de pêcheurs'
  const long=generatedBook(JSON.stringify({...source,genre}),false,2,idea)
  assert.ok(long.direction.includes(genre))
  assert.deepEqual(bookFile(readBook(bookFile(long))),bookFile(long))
  const french=generatedBook(JSON.stringify({titre:'Une nuit',situation:'En gare.',personnages:[{nom:'A',voix:'Brève'}]}),false,2,idea)
  assert.equal(french.people[0].voice,'Brève')
  assert.equal(authorRequest(idea,false,'writer').messages[1].content,idea)
  const imported=bookFile(book())
  delete imported.book.people
  assert.throws(()=>readBook(imported))
})

test('repair only complete unambiguous objects and leave punctuation inside text untouched',()=>{
  const raw='Voici le livre.\n```json\n{"title":"Test, }","premise":"Une\nîle, ]","people":[{"name":"Zoé",},],}\n```'
  const out=generatedBook(raw,false,2,idea)
  assert.equal(out.title,'Test, }')
  assert.equal(out.premise,'Une\nîle, ]')
  assert.equal(out.people[0].name,'Zoé')
  assert.deepEqual(replyObject('<think>ignore {"title":0}</think> {"title":"A"}'),{title:'A'})
  for (const raw of ['[]','null','[{"title":"A"}]','{"book":{"title":"A"}','{"title":"A"} {"title":"B"}',
    '{"title":"A"} {','<think>{"title":"A"}','{"a": "x', 'not json']) assert.throws(()=>replyObject(raw))
  assert.throws(()=>generatedBook('{"title":"only"}',false,2,idea))
})

test('recovery is explicit, editable and isolated from reader settings and invalid profiles',()=>{
  const response=JSON.stringify({...source,adult:true,people:[{name:'Lise'},{name:'LISE'},null,{name:'Eric'}]})
  assert.throws(()=>generatedBook(response,false,3,idea))
  const options={idea,adult:false,pace:3}
  const draft=recoverBook(response,options)
  assert.equal(draft.premise,source.premise)
  assert.equal(draft.brief,idea)
  assert.equal(draft.adult,false)
  assert.equal(draft.pace,3)
  assert.deepEqual(draft.people.map(p=>p.name),['Lise','Eric'])
  assert.equal(recoverBook('broken',options).premise,idea)
  assert.equal(recoverBook('{"title":"Piste"}',options).title,'Piste')
  assert.equal(recoverBook('broken',options).title,'')
})

test('history alternates real turns including Continue, preserves input modes, and never replays the latest cue',()=>{
  const run=begin(book())
  applyTurn(run,'',turn('Tu pars ?'))
  applyTurn(run,'Non.',turn('Je le rends alors ?'),'speech')
  applyTurn(run,'',turn('Le guichet ferme à six heures.'))
  applyTurn(run,'Je reprends le billet.',turn('D’accord.'),'action')
  const restored=check(run)
  const {messages}=narratorRequest(restored,'Combien je te dois ?','writer','speech')
  assert.deepEqual(messages.map(m=>m.role),['system','user','assistant','user','assistant','user','assistant','user','assistant','user'])
  const data=messages.slice(1).map(m=>JSON.parse(m.content))
  assert.equal(data[0].originalBrief,idea)
  assert.equal(data[0].scene,undefined)
  assert.deepEqual(data[1].lines,[line('Tu pars ?')])
  assert.deepEqual(data[2],{action:'Non.',mode:'speech'})
  assert.deepEqual(data[4],{instruction:'Continue'})
  assert.equal(data[6].mode,'action')
  assert.equal(data.at(-1).action,'Combien je te dois ?')
  assert.equal(data.at(-1).mode,'speech')
  assert.equal(JSON.stringify(messages).split('Combien je te dois ?').length,2)
  const selected=last(restored)
  const focus=JSON.parse(directorRequest(restored,selected,selected.lines.at(-2).id,'test').messages[1].content).focus
  assert.equal(focus.mode,'action')
  applyTurn(restored,'',{...turn('À demain.'),endScene:true,nextTitle:'Demain'})
  const recap=JSON.parse(recapRequest(restored,'writer').messages[1].content)
  assert.equal(recap.scene[1].mode,'speech')
})

test('minimal dialogue is accepted without title, names are stable, and role violations remain errors',()=>{
  const run=begin(book())
  const answer=readTurn(JSON.stringify({lines:[line('lise : « On rentre ? »','LISE'),line('La voie est libre.','Narrator')]}),run)
  assert.deepEqual(answer.lines,[line('On rentre ?'),line('La voie est libre.','Narrateur')])
  assert.equal(answer.endScene,false)
  for(const speaker of ['Moi','tu','Joueur']) assert.throws(()=>readTurn(JSON.stringify({lines:[line('Oui',speaker)]}),run),/hero/)
  assert.throws(()=>readTurn('{"lines":[]}'))
  assert.throws(()=>readTurn('{"lines":[{"speaker":"Lise","text":"Oui"}],"endScene":"yes"}'))
})

test('alternative starts from the original decision, discarding it leaves storage untouched',()=>{
  const run=begin(book())
  applyTurn(run,'',turn('Tu pars ?','Un départ est possible.'))
  applyTurn(run,'Non.',turn('D’accord.','Lise accepte.'),'speech')
  const stored=check(run), scene=last(stored), anchor=scene.lines.at(-1).id
  const snapshot=JSON.stringify(stored)
  const alt=alternative(stored,anchor)
  assert.equal(alt.mode,'speech')
  assert.equal(alt.input,'Non.')
  assert.deepEqual(last(alt.run).progress.changes,['Un départ est possible.'])
  assert.equal(last(alt.run).lines.length,1)
  applyTurn(alt.run,alt.input,turn('Tu pouvais prévenir.'),alt.mode)
  assert.equal(JSON.stringify(stored),snapshot)
  assert.deepEqual(last(check(alt.run)).lines.map(l=>l.text),['Tu pars ?','Non.','Tu pouvais prévenir.'])
  assert.equal(alternative(stored,scene.lines[0].id),null)
  scene.pictures.push({anchor,file:crypto.randomUUID()+'.png'})
  assert.equal(alternative(stored,anchor),null)
  scene.lastTurn.offset=0
  assert.throws(()=>check(stored),/archive/)
})

test('legacy stories without mode or turn metadata can continue and cannot be rewritten retroactively',()=>{
  const run=begin(book())
  applyTurn(run,'',turn('A'))
  applyTurn(run,'B',turn('C'))
  delete last(run).lastTurn
  for (const l of last(run).lines) { delete l.mode; delete l.turnStart }
  assert.equal(alternative(run,last(run).lines.at(-1).id),null)
  const {messages}=narratorRequest(check(run),'D','writer')
  assert.equal(messages.length,6)
  assert.equal(JSON.parse(messages[3].content).mode,'auto')
  last(run).lines[1].mode='bogus'
  assert.throws(()=>check(run),/archive/)
})
