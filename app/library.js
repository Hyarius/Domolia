import { newId, models, profileFields } from './story.js'

export const samples = [
  {
    id: 'rail', art: 0, genre: 'Mystère', title: 'Le dernier train',
    premise: 'À minuit, dans les Vosges, un train disparu en 1936 s’arrête devant toi. Ta sœur a disparu ici il y a onze ans. Un billet à ton nom porte la date de demain.',
    hero: 'Une personne adulte venue chercher sa sœur Lucie. Tu portes un manteau de laine et une montre arrêtée à minuit.',
    cast: 'Alma, 38 ans, contrôleuse au manteau rouge, valise noire. Elle cache une dette envers Lucie. Lucie, horlogère de 34 ans aux yeux gris, a disparu onze ans plus tôt.',
    people: [{name:'Alma', appearance:'38 ans, manteau rouge, valise noire à fermoir de cuivre.', personality:'Observatrice et secrète.', history:'Contrôleuse du train. Elle a une dette envers Lucie.', voice:'Phrases courtes et énigmatiques.'}],
    direction: 'Un mystère ferroviaire à huis clos. Des indices concrets, des silences, aucun effet gratuit. La montre réagit aux mensonges. Ne révèle pas tout à la fois.',
    pace: 2, adult: false,
    opening: {title: 'Le quai oublié', lines: [
      {speaker: 'Narrateur', text: 'Minuit. Sous la pluie, le panneau de la gare grésille. Pour la première fois depuis onze ans, une destination s’y affiche. Le nom de ta sœur.'},
      {speaker: 'Narrateur', text: 'Une femme en manteau rouge descend du train. Elle porte la valise de Lucie. Le même fermoir de cuivre, la même rayure en forme de lune.'},
      {speaker: 'Alma', text: 'Tu es en avance. D’habitude, tu arrives juste après sa mort.'}
    ]}
  },
  {
    id: 'sea', art: 1, genre: 'Fantastique', title: 'Les archives englouties',
    premise: 'Sous les voûtes d’une bibliothèque inondée, chaque livre renferme un souvenir que quelqu’un a vendu. L’eau monte et tu dois racheter le tien avant la marée haute.',
    hero: 'Cartographe adulte, tu dessines de mémoire des lieux où tu ne te souviens pas avoir mis les pieds.',
    cast: 'Nadir, batelier de 45 ans, chemise blanche et lanterne de laiton. Sa voix s’efface à chaque mensonge.',
    people: [{name:'Nadir', appearance:'45 ans, chemise blanche et lanterne de laiton.', personality:'Pragmatique, prudent.', history:'Batelier des archives englouties.', voice:'Sa voix s’efface à chaque mensonge.'}],
    direction: 'Une exploration mystérieuse et sensible. Chaque souvenir retrouvé possède un prix.',
    pace: 2, adult: false,
    opening: {title: 'La salle des marées', lines: [
      {speaker:'Narrateur', text:'La barque glisse entre les rayonnages. À la lueur de la lanterne, une centaine de livres portent ton écriture.'},
      {speaker:'Nadir', text:'Lequel veux-tu sauver ? Dans dix minutes, cette salle sera sous l’eau.'}
    ]}
  },
  {
    id: 'sky', art: 2, genre: 'Aventure', title: 'La cité du couchant',
    premise: 'Le dernier dirigeable pour la cité suspendue embarque un ambassadeur qui prétend être toi. À l’atterrissage, le conseil devra choisir lequel de vous deux croire.',
    hero: 'Diplomate adulte à bord de l’Aurore, tu caches sous ton gant une cicatrice en forme de couronne.',
    cast: 'Iris, capitaine de 42 ans, veste bleu nuit et monocle de cuivre. Elle veut protéger son équipage.',
    people: [{name:'Iris', appearance:'42 ans, veste bleu nuit et monocle de cuivre.', personality:'Protectrice, pince-sans-rire.', history:'Capitaine de l’Aurore.', voice:'Un ton direct, ponctué de traits d’esprit.'}],
    direction: 'Aventure rétrofuturiste avec des duels verbaux et de l’humour pince-sans-rire.',
    pace: 3, adult: false,
    opening: {title: 'À bord de l’Aurore', lines: [
      {speaker:'Narrateur', text:'La cité surgit au-dessus des nuages. Sur le pont, une silhouette qui a ton visage salue la foule du balcon royal.'},
      {speaker:'Iris', text:'Ton double connaît le mot de passe. Il a même la cicatrice. Tu as mieux à me montrer ?'}
    ]}
  }
]
export const blank = () => ({id: newId(), title:'', genre:'', premise:'', hero:'', cast:'', direction:'', art:0, pace:2, adult:false})
export const initial = () => ({version:1, templates:[], runs:[], models:{...models}})
export const filePattern = /^[0-9a-f-]{36}[.](png|jpeg|webp)$/
const idPattern = /^[0-9a-f-]{36}$/
const string = (s, limit) => typeof s === 'string' && s.length <= limit
const pace = n => Number.isInteger(n) && n >= 0 && n <= 4
export const validModel = s => string(s, 120) && /^[a-zA-Z0-9._:/-]+$/.test(s)
const validProfiles = values => Array.isArray(values) && values.length <= 24 && values.every(p =>
  string(p.name,60) && Object.keys(profileFields).every(f=>string(p[f],900)))
const validSpec = s => (s.people === undefined || (validProfiles(s.people) && s.people.length<=12)) && string(s.title,90) && s.title.trim() && string(s.genre,40) &&
  string(s.premise,4800) && string(s.hero,1800) && string(s.cast,4500) && string(s.direction,2200) &&
  Number.isInteger(s.art) && s.art >= 0 && s.art <= 2 && pace(s.pace) && typeof s.adult === 'boolean'
function validScene(s) {
  const m = s.memory
  return string(s.title,90) && string(m.summary,3000) && Array.isArray(m.cast) && m.cast.length <= 32 &&
    m.cast.every(c => string(c.name,60) && string(c.appearance,900) && string(c.state,450)) &&
    Array.isArray(m.threads) && m.threads.length <= 8 && m.threads.every(t => string(t,260)) &&
    Array.isArray(s.lines) && s.lines.length <= 120 && s.lines.every(l => idPattern.test(l.id) &&
      ['story','player'].includes(l.role) && string(l.text,3000) && string(l.speaker,60)) &&
    Array.isArray(s.pictures) && s.pictures.every(p => filePattern.test(p.file) && s.lines.some(l => l.id === p.anchor)) &&
    (s.next === undefined || string(s.next,90))
}
export function validate(data) {
  try {
    const ids = new Set()
    const unique = id => idPattern.test(id) && !ids.has(id) && ids.add(id)
    if (data.version === 1 && validModel(data.models.text) && validModel(data.models.image) &&
        Array.isArray(data.templates) && data.templates.every(t => unique(t.id) && validSpec(t) && !t.opening) &&
        Array.isArray(data.runs) && data.runs.every(r => unique(r.id) && validSpec(r.spec) && validProfiles(r.profiles) &&
          typeof r.pending === 'boolean' && Number.isFinite(r.updated) && pace(r.pace) && string(r.notes,1800) &&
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
