import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as engine from '../app/story.js'
import { setLanguage } from '../app/i18n.js'
import { blank } from '../app/library.js'

afterEach(() => setLanguage('fr'))

const template = () => ({
  ...blank(), title: 'Fixture', genre: 'Mystery', premise: 'A station', hero: 'Passenger', direction: 'Listen',
  people: [{ name: 'Alma', appearance: 'Red coat', personality: 'Quiet', history: 'Driver', voice: 'Calm' }]
})
const system = run => engine.narratorRequest(run, '', 'writer').messages[0].content

test('French narrator prompt enforces dialogue format, stable speakers and out-of-character directions', () => {
  const run = engine.begin(template())
  run.pace = 0
  const prompt = system(run)
  assert.match(prompt, /Reply format — follow strictly/)
  assert.match(prompt, /Spoken words appear ONLY in a character line/)
  assert.match(prompt, /A Narrateur line is prose only: never put dialogue, quoted speech or reported speech in it/)
  assert.match(prompt, /Bad: \{"speaker":"Narrateur","text":"« On y va \? » demande-t-elle\."\}/)
  assert.match(prompt, /Good: \[\{"speaker":"Narrateur","text":"Elle se tourne vers la porte\."\},\{"speaker":"Elea","text":"On y va \?"\}\]/)
  assert.match(prompt, /Speaker names are stable and exact/)
  assert.match(prompt, /Never switch between a name and a description/)
  assert.match(prompt, /out-of-character direction to apply silently/)
  assert.match(prompt, /characters did not hear it and must not answer it as dialogue/)
  assert.match(prompt, /Never tell the hero what to do next/)
  assert.match(prompt, /not clinical body-part inventories/)
  assert.match(prompt, /The word budget applies to the whole reply, all lines combined/)
  assert.match(prompt, /at most 50 words total across all lines/)
  assert.match(prompt, /Fill change whenever this turn establishes or modifies a concrete fact about state, clothing, position, knowledge, identity or decision/)
})

test('English narrator prompt uses English format examples and the same craft rules', () => {
  setLanguage('en')
  const run = engine.begin(template())
  const prompt = system(run)
  assert.match(prompt, /Bad: \{"speaker":"Narrator","text":"“Are we going\?” she asks\."\}/)
  assert.match(prompt, /Good: \[\{"speaker":"Narrator","text":"She turns toward the door\."\},\{"speaker":"Elea","text":"Are we going\?"\}\]/)
  assert.match(prompt, /A Narrator line is prose only: never put dialogue/)
  assert.match(prompt, /Use English for all content\./)
  assert.match(prompt, /Speaker names are stable and exact/)
  assert.match(prompt, /out-of-character direction to apply silently/)
  assert.match(prompt, /The word budget applies to the whole reply, all lines combined/)
})

test('adult narrator explicitly writes consensual explicit scenes instead of fading to black',()=>{
  const run = engine.begin({...template(), adult: true})
  const prompt = system(run)
  assert.match(prompt, /Adult fiction for consenting fictional adults aged 18 or over/)
  assert.match(prompt, /Explicit sexual content is wanted/)
  assert.match(prompt, /do not fade to black, skip, summarize or soften/)
  assert.match(prompt, /write explicit sexual content directly and concretely/)
  assert.match(prompt, /avoid clinical inventories.*euphemism, fade-to-black and abrupt cuts/)
  assert.match(prompt, /hero's observable anatomy and physical reactions/)
  assert.match(prompt, /without choosing new actions, desires or consent for the hero/)
  assert.match(prompt, /Never sexualize minors/)
})

test('speaker label variants collapse onto the existing identity without merging distinct names', () => {
  const run = engine.begin(template())
  engine.applyTurn(run, '', {
    title: 'Platform',
    lines: [
      { speaker: "L'imperméable", text: 'Elle tourne son badge.' },
      { speaker: 'Marc', text: 'Bonjour.' }
    ],
    endScene: false
  })
  const turn = engine.readTurn(JSON.stringify({
    lines: [
      { speaker: "Femme à l’imperméable", text: 'Vous venez ?' },
      { speaker: 'Marceline', text: 'Pas elle.' },
      { speaker: "Femme à l'imperméable", text: 'Tant pis.' }
    ]
  }), run)
  assert.deepEqual(turn.lines.map(line => line.speaker), ["L'imperméable", 'Marceline', "L'imperméable"])
})

test('every rhythm budget applies to the combined reply', () => {
  for (const pace of engine.rhythms.keys()) {
    assert.match(engine.rhythms[pace][2], /total/)
  }
  assert.match(engine.rhythms[0][2], /50 words total across all lines/)
  assert.match(engine.rhythms[4][2], /550 words total/)
})
