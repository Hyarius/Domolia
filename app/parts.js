import { rhythms, profileFields, inputModes, isNarrator } from './story.js'
import { t } from './i18n.js'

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
  return `<nav>${[['home','book','nav.home'],['library','pages','nav.library'],['settings','settings','nav.settings']]
    .map(([id,img,key]) => `<button data-act="${id}" ${active===id?'aria-current="page"':''}>${icon(img)}${e(t(key))}</button>`).join('')}</nav>`
}
export function heading(title, back='back', actions='') {
  return `<header>${control(back,'back',t('common.back'),'plain')}<h2>${e(title)}</h2>${actions}</header>`
}
export function field(key,label,value,limit,rows=0,placeholder='',required=false) {
  const attrs = `id="${key}" name="${key}" maxlength="${limit}" placeholder="${e(placeholder)}" ${required?'required':''}`
  return `<label class="field"><span>${e(label)}</span>${rows ?
    `<textarea rows="${rows}" ${attrs}>${e(value)}</textarea>` :
    `<input type="text" ${attrs} value="${e(value)}">`}</label>`
}
export function slider(value) {
  return `<section class="slider"><div class="row"><label for="pace">${e(t('slider.pace'))}</label><strong id="paceLabel">${e(rhythms[value][0])}</strong></div>
    <input id="pace" aria-label="${e(t('slider.paceAria'))}" type="range" min="0" max="4" step="1" value="${value}">
    <div class="row small"><span>${e(t('slider.participate'))}</span><span>${e(t('slider.read'))}</span></div>
    <p id="paceHint">${e(rhythms[value][1])}</p></section>`
}
export function editForm(book, active=false) {
  const premise=field('premise',t('field.premise'),book.premise,9000,4,t('field.premisePlaceholder'),true)
  const briefFirst=active||!!book.brief
  return `<form id="edit" class="pad stack">
    ${active?`<p class="hint">${e(t('edit.reframeHint'))}</p>`:field('title',t('field.title'),book.title,90,0,t('field.titlePlaceholder'),true)}
    ${briefFirst?'':premise}
    <div>${field('brief',t('field.brief'),book.brief||'',6000,4,t('field.briefPlaceholder'))}
    <p class="hint">${e(t('field.briefHint'))}</p></div>
    ${briefFirst?premise:''}
    ${field('hero',t('field.hero'),book.hero,4000,3,t('field.heroPlaceholder'))}
    ${field('genre',t('field.genre'),book.genre,40,0,t('field.genrePlaceholder'))}
    ${field('cast',t('field.cast'),book.cast,9000,4,t('field.castPlaceholder'))}
    <div><h3>${e(t('field.peopleTitle'))}</h3><div id="people">${(book.people||[]).map(profileEditor).join('')}</div>
      ${button('addPerson',t('field.addPerson'),'plus','text')}</div>
    ${field('direction',t('field.direction'),book.direction,4500,3,t('field.directionPlaceholder'))}
    ${slider(book.pace)}
    <label class="toggle"><input id="adult" type="checkbox" ${book.adult?'checked':''}>
      <span><b>${e(t('field.adultTitle'))}</b><small>${e(t('field.adultConfirmEdit'))}</small></span></label>
    ${active?'':`<p class="hint">${e(t('field.editHint'))}</p>`}
  </form>`
}

export function bubbles(current) {
  return current.lines.map(l => {
    const mine = l.role === 'player'
    const narrator = !mine && isNarrator(l.speaker)
    const tone = [...l.speaker].reduce((n,c) => n + c.codePointAt(0),0) % 5
    const label = mine ? t('role.player') : narrator ? t('role.narrator') : l.speaker
    return `<div class="line ${mine?'mine':narrator?'voice':'cast tone'+tone}">
      <button class="bubble" data-line="${l.id}" aria-haspopup="dialog">
      <span class="by">${narrator?icon('feather'):''}${e(label)}${mine&&l.mode&&l.mode!=='auto'?' · '+e(inputModes[l.mode]):''}</span><span class="speech">${e(l.text)}</span></button>
      ${current.pictures.filter(p => p.anchor === l.id).map(p =>
        `<button class="picture" data-act="zoom:${p.file}"><img src="pictures/${p.file}" alt="${e(t('chat.pictureAlt'))}"></button>`).join('')}
      </div>`
  }).join('')
}

export function profileEditor(person={}) {
  const prefix='c'+crypto.randomUUID()
  const labels={name:t('field.name'),...profileFields}
  return `<details class="panel person" ${person.name?'':'open'}><summary>${e(person.name||t('field.newPerson'))}</summary>
    <div class="stack">${Object.entries(labels).map(([key,label])=>field(prefix+key,label,person[key]||'',key==='name'?60:1800,key==='name'?0:2)).join('')}
    ${button('dropPerson',t('field.dropPerson'),'trash','text danger')}</div></details>`
}

export function refinePanel() {
  return `<section class="panel stack refinePanel">
    <h3>${e(t('refine.title'))}</h3>
    <p class="hint">${e(t('refine.hint'))}</p>
    <label class="field"><span>${e(t('refine.label'))}</span>
      <textarea id="refineInstruction" maxlength="2000" rows="3" placeholder="${e(t('refine.placeholder'))}"></textarea></label>
    <button type="button" class="secondary" data-act="refineAI">${icon('sparkle')}${e(t('refine.button'))}</button>
    <p class="hint">${e(t('refine.note'))}</p>
  </section>`
}

export function ideaForm(data,saved,error) {
  return `<form class="stack pad" id="author">
    ${field('idea',t('idea.label'),data.idea,6000,6,t('idea.placeholder'),true)}
    ${slider(data.pace)}
    <label class="toggle"><input id="adult" type="checkbox" ${data.adult?'checked':''}><span><b>${e(t('field.adultTitle'))}</b>
    <small>${e(t('field.adultConfirmIdea'))}</small></span></label>
    <p class="hint">${e(t('idea.hint'))}</p>
    ${saved?`<button class="primary" type="submit">${icon('sparkle')}${e(t('idea.generate'))}</button>`:button('authorKey',t('settings.enterKey'),'key')}
    <div id="authorError" role="alert">${error?`<section class="panel stack">
      <h3>${e(t('idea.errorTitle'))}</h3><p>${e(error)}</p>
      <p class="hint">${e(t('idea.errorHint'))}</p>
      ${button('recoverBook',t('idea.recover'),'edit','secondary')}
      ${button('writeSimple',t('idea.writeSimple'),'retry','text')}
      </section>`:''}</div>
    <div><p class="hint">${e(t('idea.localHint'))}</p>
      ${button('clearIdea',t('idea.clearDraft'),'trash','text')}</div>
  </form>`
}
