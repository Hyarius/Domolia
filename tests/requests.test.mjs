import test from 'node:test'
import assert from 'node:assert/strict'
import { example, templates, inspect } from '../app/requests.js'
import { initial } from '../app/library.js'
import { authorRequest } from '../app/books.js'
import { styles } from '../app/art.js'
import { kinds, endpoint } from '../app/traces.js'

test('all journal operations have offline templates without reading any saved story',()=>{
  const db={...initial(),get runs(){throw Error('private')},get templates(){throw Error('private')}}
  for (const kind of Object.keys(kinds)) assert.ok(templates[kind])
  for (const kind of Object.keys(templates)) {
    const {op,body}=example(kind,db)
    const html=inspect(op,body)
    assert.ok(html.includes(endpoint(op).path))
    assert.ok(html.includes('Bearer [masqué]'))
    if (endpoint(op).method==='GET') {
      assert.equal(body,undefined)
      assert.match(html,/Aucun corps/)
    } else {
      assert.ok(html.includes('Corps JSON complet'))
      const expected=op==='image'?db.models.image:op==='novelaiImage'?db.models.novelai:['book','simple','refine'].includes(kind)?db.models.book:db.models.text
      assert.equal(body.model,expected)
    }
  }
})

test('book variants, narrative branches, input modes and checkpoint data use production builders',()=>{
  const db=initial()
  const request=(kind,pace=2)=>example(kind,db,true,pace,'speech').body
  for (const kind of ['book','simple']) {
    assert.deepEqual(request(kind),authorRequest('{{idée}}',true,db.models.book,kind==='simple'))
  }
  const cue=kind=>JSON.parse(request(kind).messages.at(-1).content)
  assert.equal(new Set(['opening','turn','continue','follow','next','resume'].map(k=>cue(k).instruction)).size,6)
  assert.ok(cue('resume').resumeAfter)
  assert.equal(cue('next').resumeAfter,undefined)
  assert.equal(cue('turn').mode,'speech')
  assert.ok(cue('rewrite').revision.discarded)
  assert.equal(cue('checkpoint').checkpoint,true)
  assert.equal(cue('recap').checkpoint,false)
  assert.deepEqual(request('turn').messages.map(m=>m.role),['system','user','assistant','user','assistant','user'])
  assert.match(request('turn',4).messages[0].content,/550 words/)
  assert.match(request('turn',0).messages[0].content,/50 words/)
})

test('image pipeline templates expose direction, placement and verification data',()=>{
  const db=initial()
  const layout=example('layout',db).body
  const verify=example('verify',db).body
  assert.equal(layout.stream,true)
  assert.equal(layout.max_tokens,640)
  assert.ok(JSON.parse(layout.messages[1].content).direction.prompt)
  assert.equal(verify.stream,true)
  assert.equal(verify.max_tokens,3072)
  const input=JSON.parse(verify.messages[1].content)
  assert.ok(input.direction.prompt)
  assert.ok(input.layout.camera)
})

test('book creation and editing use their own JSON-capable model',()=>{
  const db={...initial(),models:{text:'roleplay-model',image:'painter',book:'book-writer'}}
  for (const kind of ['book','simple','refine'])
    assert.equal(example(kind,db).body.model,'book-writer')
  assert.equal(example('turn',db).body.model,'roleplay-model')
  assert.equal(example('image',db).body.model,'painter')
})

test('illustration instructions respect the selected moment, style and audience',()=>{
  for (const preset of Object.keys(styles)) for (const adult of [false,true]) {
    const db={...initial(),art:{preset,details:'Blue ink'}}
    const director=example('director',db,adult).body
    const system=director.messages[0].content
    const input=JSON.parse(director.messages[1].content)
    assert.match(system,/clothing and pose through focusLineIndex/)
    assert.equal(input.scene[input.focusLineIndex].text,input.focus.text)
    const {prompt}=example('image',db,adult).body
    assert.ok(prompt.startsWith(input.visualStyle))
    assert.ok(prompt.includes('{{cadrage}}'))
    assert.ok(prompt.includes('{{détails de la scène et portraits visibles}}'))
    const manual=example('manual',db,adult).body.prompt
    assert.ok(manual.includes('{{mes détails facultatifs}}'))
    assert.ok(!manual.includes('portraits visibles'))
    if (adult && !['cinema','custom'].includes(preset)) {
      assert.match(system,/explicitly establishes partial or full nudity/)
      assert.match(prompt,/non-photorealistic illustration.*fictional adults/)
    } else {
      assert.match(system,/Keep people clothed/)
      assert.doesNotMatch(system,/partial or full nudity/)
      assert.match(prompt,/fully clothed|No photorealistic nudity/)
    }
  }
})

test('the preview escapes untrusted content without applying the log size limit',()=>{
  const markup='</pre><img src=x>'
  const html=inspect('chat',{model:markup,messages:[{role:'user',content:markup+'x'.repeat(70000)+'END'}]})
  assert.ok(!html.includes('<img'))
  assert.match(html,/&lt;img/)
  assert.equal(html.split('END').length,3)
})

import { validate, blank } from '../app/library.js'
import { begin, scene, newId, emptyMemory } from '../app/story.js'
import { compose } from '../app/art.js'

test('pictures from older libraries load and an approved prompt round-trips without duplicating style',()=>{
  const db=initial(),run=begin({...blank(),title:'Train'})
  db.runs.push(run)
  const current=scene('Platform',emptyMemory(),[{speaker:'Alma',text:'Hi'}])
  run.scenes=[current]
  const picture={anchor:current.lines[0].id,file:newId()+'.png'}
  current.pictures.push(picture)
  validate(db)
  const plan=compose({shot:'Wide.',prompt:'A train.',details:'Two red carriages.'},db.models.image,false,db.art)
  Object.assign(picture,plan.reference)
  const saved=validate(JSON.parse(JSON.stringify(db))).runs[0].scenes[0].pictures[0]
  assert.deepEqual(compose({shot:saved.shot,prompt:saved.description,details:saved.details},db.models.image,false,db.art),plan)
  assert.ok(compose({prompt:'x'.repeat(1500)},'test',false).overflow>0)
  picture.details={invalid:true}
  assert.throws(()=>validate(db),/archive/)
  delete picture.details
  picture.description='x'.repeat(3001)
  assert.throws(()=>validate(db),/archive/)
})
