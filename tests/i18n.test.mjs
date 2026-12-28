import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { catalogs, setLanguage, getLanguage, t, languageName, locale } from '../app/i18n.js'
import * as engine from '../app/story.js'
import { authorRequest, generatedBook } from '../app/books.js'
import { initial, validate } from '../app/library.js'
import * as views from '../app/views.js'
import { bubbles } from '../app/parts.js'
import { templates } from '../app/requests.js'
import { kinds, phases, scrub } from '../app/traces.js'
import { styles } from '../app/art.js'

afterEach(() => setLanguage('fr'))

const sampleBook = () => generatedBook(JSON.stringify({
  title: 'North', genre: 'Mystery', premise: 'An island', hero: 'Cartographer',
  cast: 'A debt', direction: 'Rising tension',
  people: [{ name: 'Ada', appearance: 'Black hat', personality: 'Quick', history: 'Doctor', voice: 'Calm' }]
}), false, 2, 'A signal')

test('French stays the default and both catalogues cover the same keys', () => {
  assert.equal(getLanguage(), 'fr')
  assert.equal(locale(), 'fr-FR')
  assert.equal(t('nav.settings'), 'Réglages')
  assert.deepEqual(Object.keys(catalogs.fr).sort(), Object.keys(catalogs.en).sort())
})

test('English localizes views, labels, logs and update messages', () => {
  setLanguage('en')
  assert.equal(getLanguage(), 'en')
  assert.equal(locale(), 'en-US')
  assert.equal(languageName(), 'English')
  const db = initial()
  const home = views.home(db)
  assert.match(home, /Your first story/)
  assert.match(home, /Generate a book/)
  assert.match(home, />Stories</)
  const settings = views.settings(db, false, {}, false, {}, { phase: 'idle', current: null })
  assert.match(settings, /Installed version unknown/)
  assert.match(settings, /Check for updates/)
  assert.match(settings, /Interface and story language/)
  assert.match(views.updateError('updateHash'), /SHA-256 digest/)
  assert.equal(templates.book, 'Book generation')
  assert.equal(kinds.recap, 'Scene summary')
  assert.equal(phases.receiving, 'Receiving')
  assert.equal(engine.rhythms[0][0], 'Step by step')
  assert.equal(engine.inputModes.speech, 'Speech')
  assert.equal(engine.profileFields.voice, 'Way of speaking')
  assert.equal(styles.ink[0], 'Graphic novel')
  assert.equal(t('error.http402'), 'Insufficient credits on this key.')
  assert.match(scrub('Bearer secret-token'), /^\[masked\]$/)
  assert.ok(!scrub('Bearer secret-token').includes('secret-token'))
  const bubbleHtml = bubbles({
    lines: [
      { id: '1', role: 'player', speaker: 'Moi', text: 'Hello', mode: 'speech' },
      { id: '2', role: 'story', speaker: 'Narrateur', text: 'Rain.' },
      { id: '3', role: 'story', speaker: 'Alma', text: 'Wait.' }
    ], pictures: []
  })
  assert.match(bubbleHtml, />You /)
  assert.match(bubbleHtml, />Narrator</)
  assert.match(bubbleHtml, /Speech/)
  assert.doesNotMatch(bubbleHtml, />Moi[ <]/)
  assert.doesNotMatch(bubbleHtml, />Narrateur[ <]/)
})

test('English generation, narration and recap prompts use English while storing canonical roles', () => {
  setLanguage('en')
  const author = authorRequest('A train', false, 'writer').messages[0].content
  assert.match(author, /novel designer/)
  assert.match(author, /contemporary English/)
  assert.match(author, /"you" for the reader/)
  assert.doesNotMatch(author, /Use "tu"/)

  const book = sampleBook()
  assert.equal(book.title, 'North')
  const run = engine.begin(book)
  assert.equal(engine.last(run).title, 'Opening')
  const opening = engine.narratorRequest(run, '', 'writer')
  assert.match(opening.messages[0].content, /Use English for all content\./)
  assert.match(opening.messages[0].content, /exact name or Narrator/)
  assert.match(opening.messages[0].content, /natural spoken English/)
  assert.doesNotMatch(opening.messages[0].content, /Use French for all content\./)

  const turn = engine.readTurn(JSON.stringify({
    title: 'Deck', lines: [{ speaker: 'Narrator', text: 'The gangway rises.' }, { speaker: 'Ada', text: 'Wait.' }],
    endScene: true, nextTitle: ''
  }), run)
  assert.equal(turn.lines[0].speaker, 'Narrateur')
  assert.equal(turn.nextTitle, 'Next')
  engine.applyTurn(run, 'I wait.', turn)
  assert.equal(engine.last(run).lines.at(-3).speaker, 'Moi')
  assert.equal(engine.isNarrator('Narrator'), true)
  assert.equal(engine.isNarrator('Narrateur'), true)

  const recap = engine.recapRequest(run, 'writer')
  assert.match(recap.messages[0].content, /maintain the memory/)
  assert.match(recap.messages[0].content, /Summarize in English/)
  assert.doesNotMatch(recap.messages[0].content, /Summarize in French/)

  for (const speaker of ['You', 'Me', 'Hero', 'Player'])
    assert.throws(() => engine.readTurn(JSON.stringify({ lines: [{ speaker, text: 'Hi' }] }), run), /hero/)
  assert.throws(() => engine.editProfile(run, 'Narrator', {}))
})

test('switching back to French restores French prompts and labels', () => {
  setLanguage('en')
  assert.match(authorRequest('A train', false, 'writer').messages[0].content, /contemporary English/)
  setLanguage('fr')
  assert.equal(getLanguage(), 'fr')
  assert.match(authorRequest('A train', false, 'writer').messages[0].content, /French interactive novel designer/)
  const run = engine.begin(sampleBook())
  const request = engine.narratorRequest(run, '', 'writer')
  assert.match(request.messages[0].content, /Use French for all content\./)
  assert.match(request.messages[0].content, /exact name or Narrateur/)
  assert.equal(engine.last(run).title, 'Ouverture')
  assert.match(views.home(initial()), /Ta première histoire/)
  assert.match(scrub('Bearer secret-token'), /^\[masqué\]$/)
})

test('legacy saves without a language validate and unknown languages are rejected', () => {
  const legacy = { ...initial() }
  delete legacy.language
  assert.doesNotThrow(() => validate(legacy))
  legacy.language = 'de'
  assert.throws(() => validate(legacy))
  assert.equal(initial().language, 'fr')
})
