import { defaultArt, validArt, validIdentities } from './art.js'
import { newId, models, profileFields, inputModes,
  MAX_SCENE_LINES, MAX_CHARACTERS, MAX_CHANGES, MAX_CHANGE_CHARS, MAX_SUMMARY,
  MAX_CAST_APPEARANCE, MAX_CAST_STATE, MAX_THREADS, MAX_THREAD_CHARS,
  MAX_PROFILES, MAX_PROFILE_FIELD, MAX_NOTES, MAX_LINE_CHARS,
  MAX_BRIEF, MAX_PREMISE, MAX_HERO, MAX_CAST, MAX_DIRECTION } from './story.js'

export const blank = () => ({id: newId(), title:'', genre:'', premise:'', hero:'', cast:'', direction:'', brief:'', pace:2, adult:false})
export const languages = ['fr', 'en']
export const initial = () => ({version:1, language:'fr', imageProvider:'openuncensored', novelai:{negative:''},
  templates:[], runs:[], models:{...models}, art:{...defaultArt}})
export const filePattern = /^[0-9a-f-]{36}[.](png|jpeg|webp)$/
const idPattern = /^[0-9a-f-]{36}$/
const string = (s, limit) => typeof s === 'string' && s.length <= limit
const pace = n => Number.isInteger(n) && n >= 0 && n <= 4
export const validLanguage = value => languages.includes(value)
export const validModel = s => string(s, 120) && /^[a-zA-Z0-9._:/-]+$/.test(s)
const validProfiles = values => Array.isArray(values) && values.length <= MAX_PROFILES && values.every(p =>
  string(p.name,60) && Object.keys(profileFields).every(f=>string(p[f],MAX_PROFILE_FIELD)))
const validSpec = s => (s.people === undefined || (validProfiles(s.people) && s.people.length<=12)) && string(s.title,90) && s.title.trim() && string(s.genre,40) &&
  string(s.premise,MAX_PREMISE) && string(s.hero,MAX_HERO) && string(s.cast,MAX_CAST) && string(s.direction,MAX_DIRECTION) &&
  (s.brief === undefined || string(s.brief,MAX_BRIEF)) && pace(s.pace) && typeof s.adult === 'boolean'
function validScene(s) {
  const m = s.memory
  const progress = p => Number.isSafeInteger(p.continues) && p.continues >= 0 &&
    Array.isArray(p.changes) && p.changes.length <= MAX_CHANGES && p.changes.every(t=>string(t,MAX_CHANGE_CHARS))
  if (s.progress !== undefined && !progress(s.progress)) return false
  if (s.lastTurn !== undefined) {
    const {offset,title,before}=s.lastTurn
    if (!Number.isInteger(offset) || offset<0 || offset>=s.lines.length || !string(title,90) || !progress(before)) return false
    const reply=s.lines.slice(offset+(s.lines[offset].role==='player'?1:0))
    if (!reply[0]?.turnStart || reply.some((l,i)=>l.role!=='story' || (i>0 && l.turnStart))) return false
  }
  return string(s.title,90) && string(m.summary,MAX_SUMMARY) && Array.isArray(m.cast) && m.cast.length <= MAX_CHARACTERS &&
    m.cast.every(c => string(c.name,60) && string(c.appearance,MAX_CAST_APPEARANCE) && string(c.state,MAX_CAST_STATE)) &&
    Array.isArray(m.threads) && m.threads.length <= MAX_THREADS && m.threads.every(t => string(t,MAX_THREAD_CHARS)) &&
    Array.isArray(s.lines) && s.lines.length <= MAX_SCENE_LINES+40 && s.lines.every(l => idPattern.test(l.id) &&
      ['story','player'].includes(l.role) && (l.turnStart===undefined || typeof l.turnStart==='boolean') &&
      (l.mode===undefined || (typeof l.mode==='string' && Object.hasOwn(inputModes,l.mode))) && string(l.text,MAX_LINE_CHARS) && string(l.speaker,60)) &&
    Array.isArray(s.pictures) && s.pictures.every(p => filePattern.test(p.file) &&
      (p.description === undefined || string(p.description,3000)) &&
      (p.details === undefined || string(p.details,3000)) &&
      (p.shot === undefined || string(p.shot,3000)) && (p.identities === undefined || validIdentities(p.identities)) &&
      s.lines.some(l => l.id === p.anchor)) &&
    (s.next === undefined || string(s.next,90))
}
export function validate(data) {
  try {
    const ids = new Set()
    const unique = id => idPattern.test(id) && !ids.has(id) && ids.add(id)
    if (data.version === 1 && (data.language === undefined || validLanguage(data.language)) &&
        (data.imageProvider === undefined || ['openuncensored', 'novelai'].includes(data.imageProvider)) &&
        (data.novelai === undefined || (data.novelai !== null && typeof data.novelai === 'object' && !Array.isArray(data.novelai) &&
          (data.novelai.negative === undefined || string(data.novelai.negative, 500)))) &&
        (data.art === undefined || validArt(data.art)) && validModel(data.models.text) && validModel(data.models.image) &&
        (data.models.book === undefined || validModel(data.models.book)) &&
        (data.models.novelai === undefined || validModel(data.models.novelai)) &&
        Array.isArray(data.templates) && data.templates.every(t => unique(t.id) && validSpec(t) && !t.opening) &&
        Array.isArray(data.runs) && data.runs.every(r => unique(r.id) && validSpec(r.spec) && validProfiles(r.profiles) &&
          typeof r.pending === 'boolean' && Number.isFinite(r.updated) && pace(r.pace) && string(r.notes,MAX_NOTES) &&
          Array.isArray(r.scenes) && r.scenes.length > 0 && r.scenes.every(validScene) &&
          (!r.pending || r.scenes.at(-1).next))) return data
  } catch { /* Corrupted or incompatible save. */ }
  throw new Error('archive')
}

let database
export async function restore() {
  database = await new Promise((resolve,reject) => {
    const request = indexedDB.open('domolia',1)
    request.onupgradeneeded = () => request.result.createObjectStore('local')
    request.onerror = () => reject(new Error('storage'))
    request.onsuccess = () => resolve(request.result)
  })
  const data = await new Promise((resolve,reject) => {
    const request = database.transaction('local').objectStore('local').get('library')
    request.onerror = () => reject(new Error('storage'))
    request.onsuccess = () => resolve(request.result)
  })
  return data === undefined ? initial() : validate(data)
}
export function save(library) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('local', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(new Error('storage'))
    tx.objectStore('local').put(library,'library')
  })
}
