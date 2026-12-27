import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { generatedBook, refineRequest, bookFile, MAX_REFINE } from '../app/books.js'
import { initial, validate } from '../app/library.js'
import { setLanguage } from '../app/i18n.js'

afterEach(() => setLanguage('fr'))

const source = {
  title: 'Le phare', genre: 'Mystère', premise: 'Une île sous la brume.', hero: 'Cartographe',
  cast: 'Une dette ancienne.', direction: 'Tension lente.',
  people: [{ name: 'Ada', appearance: 'Chapeau noir', personality: 'Vive', history: 'Médecin', voice: 'Posée' }]
}
const book = () => generatedBook(JSON.stringify(source), true, 1, 'Idée initiale du lecteur')

test('refinement requests carry the current book and the requested changes without local IDs', () => {
  const current = book()
  const body = refineRequest(current, 'Change le nom d’Ada en Zoé et rends-la plus méfiante.', 'writer')
  assert.equal(body.model, 'writer')
  assert.equal(body.max_tokens, 8192)
  assert.equal(body.stream, true)
  assert.equal(body.response_format.type, 'json_object')
  assert.equal(body.temperature, 0.4)
  assert.equal(body.messages.length, 2)
  const system = body.messages[0].content
  assert.match(system, /revising an existing book/)
  assert.match(system, /contemporary French/)
  assert.match(system, /Use "tu" for the reader/)
  assert.match(system, /Preserve every detail that was not requested to change/)
  assert.match(system, /never change the fact that the player plays the hero/i)
  assert.match(system, /Return ONLY a JSON object/)
  const payload = JSON.parse(body.messages[1].content)
  assert.equal(payload.book.title, 'Le phare')
  assert.equal(payload.book.premise, 'Une île sous la brume.')
  assert.equal(payload.book.people[0].name, 'Ada')
  assert.equal(payload.book.people[0].voice, 'Posée')
  assert.equal(payload.book.brief, 'Idée initiale du lecteur')
  assert.equal(payload.requestedChanges, 'Change le nom d’Ada en Zoé et rends-la plus méfiante.')
  assert.equal(Object.hasOwn(payload.book, 'id'), false)
  const simple = refineRequest(current, 'Ajoute une tempête.', 'writer', true)
  assert.equal(simple.stream, false)
  assert.equal(simple.response_format, undefined)
})

test('English refinement prompts use English while instruction can be in any language', () => {
  setLanguage('en')
  const body = refineRequest(book(), 'Rename Ada to Zoe', 'writer')
  const system = body.messages[0].content
  assert.match(system, /contemporary English/)
  assert.match(system, /Use "you" for the reader/)
  assert.match(system, /how they address the player/)
  assert.doesNotMatch(system, /Use "tu"/)
  assert.match(system, /requestedChanges may be written in any language/)
})

test('English book aliases parse and a player entry in the supporting cast is ignored', () => {
  const raw = JSON.stringify({
    title: 'The Island', genre: 'Mystery', setting: 'A foggy rock.', protagonist: 'Cartographer',
    relationships: 'A debt.', guidance: 'Slow tension.',
    characters: [
      { name: 'Ada', look: 'Red coat', backstory: 'Doctor', temperament: 'Sharp', speech: 'Calm' },
      { name: 'You', look: 'Player duplicate' }
    ]
  })
  const generated = generatedBook(raw, false, 2, 'Reader brief')
  assert.equal(generated.title, 'The Island')
  assert.equal(generated.premise, 'A foggy rock.')
  assert.equal(generated.hero, 'Cartographer')
  assert.equal(generated.cast, 'A debt.')
  assert.equal(generated.direction, 'Slow tension.')
  assert.deepEqual(generated.people.map(person => person.name), ['Ada'])
  assert.equal(generated.people[0].appearance, 'Red coat')
  assert.equal(generated.people[0].history, 'Doctor')
  assert.equal(generated.people[0].personality, 'Sharp')
  assert.equal(generated.people[0].voice, 'Calm')
})

test('refinement validates the instruction and protects reader settings in the applied result', () => {
  const current = book()
  for (const instruction of ['', '   ', null, 'x'.repeat(MAX_REFINE + 1)])
    assert.throws(() => refineRequest(current, instruction, 'writer'), /format/)
  const raw = JSON.stringify({
    ...source, title: 'Le phare — révisé', adult: false, pace: 4, brief: 'Détournée', id: 'forged',
    people: [...source.people, { name: 'Marius', appearance: 'Barbu', personality: 'Bourru', history: 'Gardien', voice: 'Grave' }]
  })
  const refined = generatedBook(raw, current.adult, current.pace, current.brief)
  assert.equal(refined.title, 'Le phare — révisé')
  assert.equal(refined.adult, true)
  assert.equal(refined.pace, 1)
  assert.equal(refined.brief, 'Idée initiale du lecteur')
  assert.notEqual(refined.id, 'forged')
  assert.deepEqual(refined.people.map(person => person.name), ['Ada', 'Marius'])
  const db = { ...initial(), templates: [{ ...refined, id: current.id }] }
  assert.doesNotThrow(() => validate(db))
  assert.equal(bookFile(db.templates[0]).book.title, 'Le phare — révisé')
})
