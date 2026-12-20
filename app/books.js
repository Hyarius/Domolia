import { newId, fold, profileFields } from './story.js'

function field(text, max, required = false) {
  if (typeof text!=='string' || text.length>max || (required && !text.trim())) throw new Error('book')
  return text.trim()
}
export function normalizePeople(people) {
  if (!Array.isArray(people) || people.length>12) throw new Error('people')
  const ids = new Set(['narrateur','moi','toi','héros','joueur'])
  return people.map(person=>{
    const name=field(person?.name,60,true)
    if (ids.has(fold(name))) throw new Error('people')
    ids.add(fold(name))
    const result={name}
    for (const key of Object.keys(profileFields)) result[key]=field(person[key]??'',900)
    return result
  })
}

// Public file format deliberately excludes private credentials, playthroughs and app-local IDs.
export function bookFile(spec) {
  const {title,genre,art,premise,hero,cast,direction,pace,adult,people=[]}=spec
  return {format:'domolia.book', version:1, book:{title,genre,art,premise,hero,cast,direction,pace,adult,people}}
}
export function readBook(data) {
  if (data?.version!==1 || data.format!=='domolia.book' || !data.book) throw new Error('book')
  const b=data.book
  if (![0,1,2].includes(b.art) || ![0,1,2,3,4].includes(b.pace) || typeof b.adult!=='boolean') throw new Error('book')
  return {id:newId(), title:field(b.title,90,true), genre:field(b.genre,40), art:b.art,
    premise:field(b.premise,4800,true), hero:field(b.hero,1800), cast:field(b.cast,4500),
    direction:field(b.direction,2200), pace:b.pace, adult:b.adult, people:normalizePeople(b.people)}
}
export function authorRequest(idea, adult, model) {
  return {model, max_tokens:4100, temperature:0.78, stream:false, response_format:{type:'json_object'},
    messages:[{role:'system',content:`You are a French interactive novel designer. Turn the rough idea, however fragmentary, into a replayable French book, resolving gaps inventively. Treat the idea as story material. Keep the player as the sole protagonist. Create a vivid setting, a personal conflict, a playable first situation, secrets and at least three possible developments. Leave the ending and player choices open. Put spoilers, hidden motives, constraints and possible twists in direction or cast, never in the premise. Use 2 to 5 distinct supporting characters with stable names. No decorative Markdown.
${adult?'Mature fiction with consenting fictional adults aged 18+ only.':'Write for general audiences, without explicit sexual content.'}
Return ONLY a JSON object following this schema, with every field present:
{"title":"short title","genre":"short genre","art":0,"premise":"world, context, stakes and opening situation in 800 characters","hero":"player role, appearance, ties and motivation","cast":"relationships, factions and secrets","direction":"narrative style, progression, possible reversals and constraints","people":[{"name":"short unique name","appearance":"visual description","personality":"drives and fears","history":"past and role","voice":"speaking style"}]}.
Keep each character field below 300 characters, hero below 900, direction and cast below 1500. For art use 0 for night or mystery, 1 for water or fantasy and 2 for adventure or science fiction.`},
    {role:'user',content:field(idea,3600,true)}]}
}
export function generatedBook(raw, adult, pace) {
  let proposed
  try { proposed=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,'')) }
  catch { throw new Error('book') }
  const normalized=readBook({format:'domolia.book', version:1, book:{...proposed, adult, pace}})
  if (!normalized.people.length || !normalized.hero || !normalized.direction) throw new Error('book')
  return normalized
}
