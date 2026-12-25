import { rhythms, profileFields, inputModes } from './story.js'

export const e = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])

const shapes = {
  book:'M12 6C9 3 5 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2v15',
  logo:'M2 9c4 0 7 1 10 4 3-3 6-4 10-4v10c-4 0-7 0-10 3-3-3-6-3-10-3zM12 13v9M12 1c.5 3 1 4 4 5-3 1-3.5 2-4 5-1-3-1-4-4-5 3-1 3-2 4-5z',
  pages:'M5 6H3v15h13v-2M8 3h13v14H8zM11 7h7M11 10h5',
  settings:'M9 3h6l.6 2.5 2 1.2L20 6l3 5-2 1.7v2.1l1 1.2-3 4-2.2-1-1.6 1-1 2H9.8l-1-2-2-1-2.3 1L2 16l1.5-2.1v-3L2 9l2.4-4 2.7 1L9 5zM15.5 12.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  plus:'M5 12h14M12 5v14', arrow:'M4 12h16m-6-6 6 6-6 6', right:'m9 6 6 6-6 6',
  back:'M20 12H4m7-7-7 7 7 7', close:'M5 5l14 14M19 5 5 19',
  send:'M12 20V4m-7 7 7-7 7 7', next:'m5 5 7 7-7 7m8-14 7 7-7 7',
  image:'M3 4h18v16H3zM3 17l5-5 4 4 4-6 5 6M10 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  edit:'M15 5l4 4M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z',
  trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  pace:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zm6 10h4v4h-4z',
  feather:'M3 21 15 9M6 17l1-7 7-7q4-3 7 0 3 3-1 7l-4 4h-4l1.5 1.5-2 2z',
  download:'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',upload:'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',
  key:'M14 4a5 5 0 1 1-2 9l-8 8H2v-5l7-7a5 5 0 0 1 5-5zM16 8h.1',
  check:'m4 13 5 5L20 6', list:'M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10',
  more:'M5 12h.2M12 12h.2M19 12h.2',retry:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  sparkle:'M11 3c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9zM19 2v6m-3-3h6'
}
export function icon(name) {
  return `<svg class="icon ${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${shapes[name]}"/></svg>`
}
export function control(action, name, label, cls='round') {
  return `<button type="button" class="${cls}" data-act="${e(action)}" aria-label="${e(label)}" title="${e(label)}">${icon(name)}</button>`
}
export function button(action,label,name,cls='primary') {
  return `<button type="button" class="${cls}" data-act="${e(action)}">${name ? icon(name) : ''}${e(label)}</button>`
}
export function nav(active) {
  return `<nav>${[['home','book','Histoires'],['library','pages','Livres'],['settings','settings','Réglages']]
    .map(([id,img,text]) => `<button data-act="${id}" ${active===id?'aria-current="page"':''}>${icon(img)}${text}</button>`).join('')}</nav>`
}
export function heading(title, back='back', actions='') {
  return `<header>${control(back,'back','Retour','plain')}<h2>${e(title)}</h2>${actions}</header>`
}
export function field(key,label,value,limit,rows=0,placeholder='',required=false) {
  const attrs = `id="${key}" name="${key}" maxlength="${limit}" placeholder="${e(placeholder)}" ${required?'required':''}`
  return `<label class="field"><span>${e(label)}</span>${rows ?
    `<textarea rows="${rows}" ${attrs}>${e(value)}</textarea>` :
    `<input type="text" ${attrs} value="${e(value)}">`}</label>`
}
export function slider(value) {
  return `<section class="slider"><div class="row"><label for="pace">Rythme</label><strong id="paceLabel">${rhythms[value][0]}</strong></div>
    <input id="pace" aria-label="Rythme de narration" type="range" min="0" max="4" step="1" value="${value}">
    <div class="row small"><span>Je participe</span><span>Je lis</span></div>
    <p id="paceHint">${rhythms[value][1]}</p></section>`
}
export function editForm(t, active=false) {
  const premise=field('premise','Situation de départ',t.premise,9000,4,'Où commence ton histoire ?',true)
  const briefFirst=active||!!t.brief
  return `<form id="edit" class="pad stack">
    ${active?'<p class="hint">Les corrections s’appliquent aux prochaines réponses de cette histoire. Le livre d’origine et les messages déjà lus restent inchangés.</p>':field('title','Titre',t.title,90,0,'Le nom de ton histoire',true)}
    ${briefFirst?'':premise}
    <div>${field('brief','Mon idée de départ',t.brief||'',6000,4,'Les règles de ton univers, le ton et ce que tu veux absolument garder…')}
    <p class="hint">Ce texte est transmis tel quel à chaque tour et reste prioritaire sur les ajouts de l’IA.</p></div>
    ${briefFirst?premise:''}
    ${field('hero','Mon personnage',t.hero,4000,3,'Identité, apparence, rôle…')}
    ${field('genre','Genre',t.genre,40,0,'Polar, romance, fantasy…')}
    ${field('cast','Liens, secrets et contexte supplémentaire',t.cast,9000,4,'Noms, apparences, liens, motivations…')}
    <div><h3>Personnages préparés</h3><div id="people">${(t.people||[]).map(profileEditor).join('')}</div>
      ${button('addPerson','Ajouter un personnage','plus','text')}</div>
    ${field('direction','Consignes au narrateur',t.direction,4500,3,'Style, rebondissements souhaités, sujets à éviter…')}
    ${slider(t.pace)}
    <label class="toggle"><input id="adult" type="checkbox" ${t.adult?'checked':''}>
      <span><b>Fiction adulte · 18+</b><small>Je confirme avoir 18 ans ou plus. Intimité entre adultes fictifs consentants uniquement.</small></span></label>
    ${active?'':'<p class="hint">Les changements s’appliqueront aux nouvelles histoires. Ton idée sera incluse dans le fichier JSON du livre.</p>'}
  </form>`
}

export function bubbles(current) {
  return current.lines.map(l => {
    const mine = l.role === 'player'
    const narrator = !mine && l.speaker.toLowerCase() === 'narrateur'
    const tone = [...l.speaker].reduce((n,c) => n + c.codePointAt(0),0) % 5
    return `<div class="line ${mine?'mine':narrator?'voice':'cast tone'+tone}">
      <button class="bubble" data-line="${l.id}" aria-haspopup="dialog">
      <span class="by">${narrator?icon('feather'):''}${e(l.speaker)}${mine&&l.mode&&l.mode!=='auto'?' · '+inputModes[l.mode]:''}</span><span class="speech">${e(l.text)}</span></button>
      ${current.pictures.filter(p => p.anchor === l.id).map(p =>
        `<button class="picture" data-act="zoom:${p.file}"><img src="pictures/${p.file}" alt="Illustration de la scène"></button>`).join('')}
      </div>`
  }).join('')
}

export function profileEditor(person={}) {
  const prefix='c'+crypto.randomUUID()
  const labels={name:'Nom',...profileFields}
  return `<details class="panel person" ${person.name?'':'open'}><summary>${e(person.name||'Nouveau personnage')}</summary>
    <div class="stack">${Object.entries(labels).map(([key,label])=>field(prefix+key,label,person[key]||'',key==='name'?60:1800,key==='name'?0:2)).join('')}
    ${button('dropPerson','Retirer le personnage','trash','text danger')}</div></details>`
}

export function ideaForm(data,saved,error) {
  return `<form class="stack pad" id="author">
    ${field('idea','Ton idée en quelques mots',data.idea,6000,6,'Ex. Je me réveille sur un bateau sans équipage. Ma sœur disparue me parle à la radio. Ambiance polar des années 80.',true)}
    ${slider(data.pace)}
    <label class="toggle"><input id="adult" type="checkbox" ${data.adult?'checked':''}><span><b>Fiction adulte · 18+</b>
    <small>Je confirme avoir 18 ans ou plus. Uniquement entre adultes fictifs consentants.</small></span></label>
    <p class="hint">Un appel à OpenUncensored prépare le contexte et les personnages. Ton idée restera dans le livre et guidera chaque scène. Tu pourras la modifier avant de jouer.</p>
    ${saved?`<button class="primary" type="submit">${icon('sparkle')}Générer le livre</button>`:button('authorKey','Saisir ma clé API','key')}
    <div id="authorError" role="alert">${error?`<section class="panel stack">
      <h3>Le livre n’a pas été enregistré</h3><p>${e(error)}</p>
      <p class="hint">Ton idée est conservée. Tu peux reprendre les éléments lisibles et les corriger sans nouvel appel.</p>
      ${button('recoverBook','Ouvrir le brouillon','edit','secondary')}
      ${button('writeSimple','Réessayer sans flux · payant','retry','text')}
      </section>`:''}</div>
    <div><p class="hint">Ton idée reste sur cet appareil jusqu’à l’enregistrement du livre ou son effacement.</p>
      ${button('clearIdea','Effacer le brouillon','trash','text')}</div>
  </form>`
}
