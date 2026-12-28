import { defaultArt, styles } from './art.js'
import { e, button, control, icon, nav, slider, field, bubbles, heading } from './parts.js'
import { rhythms, models, novelaiModels, inputModes, replyIndex } from './story.js'
import { t, locale, languageOptions, getLanguage, hasMessage } from './i18n.js'

function row(spec, action, detail, extra='') {
  return `<article class="entry"><button class="select" data-act="${action}">
    <span><b>${e(spec.title)}</b><small>${e(detail)}${spec.adult?' · 18+':''}</small></span></button>
    ${extra||control(action,'right',t('library.open'),'plain')}</article>`
}
const bookRow = tpl => row(tpl,'info:'+tpl.id,tpl.genre||t('library.personal'),control('edit:'+tpl.id,'edit',t('library.edit'),'plain'))
function welcome() {
  return `<div class="welcome stack">
    <div><span class="over">${e(t('home.welcomeOver'))}</span><h2>${e(t('home.welcomeTitle'))}</h2>
      <p>${e(t('home.welcomeText'))}</p></div>
    ${button('generate',t('home.generate'),'sparkle')}
    ${button('create',t('home.write'),'edit','secondary')}
    ${button('importBook',t('home.importBook'),'upload','text')}
    </div>`
}
export function home(db) {
  const runs=[...db.runs].sort((a,b)=>b.updated-a.updated)
  const latest=runs[0]
  const current=latest?.scenes.at(-1)
  const line=current?.lines.at(-1)
  const empty=!latest&&!db.templates.length
  return `<header class="brand"><h1>${icon('logo')}Domolia</h1>${empty?control('settings','key',t('home.connect'),'plain'):button('create',t('home.create'),'plus','outline')}</header>
   <div class="scroll"><div class="pad stack home">
    ${empty?welcome():''}
    ${latest ? `<section class="resume stack">
      <div class="row"><span class="over">${e(t('home.sceneOver',{n:latest.scenes.length}))}</span>${control('manage:'+latest.id,'more',t('home.storyOptions'),'plain')}</div>
      <h2>${e(latest.spec.title)}</h2><p>${e(line?.text||current.title)}</p>
      ${button('run:'+latest.id,t('home.resume'),'arrow')}</section>`:''}
    ${runs.length>1 ? `<section><h2>${e(t('home.otherStories'))}</h2>
      ${runs.slice(1).map(r=>row(r.spec,'run:'+r.id,t('home.sceneDetail',{n:r.scenes.length,title:r.scenes.at(-1).title}),
        control('manage:'+r.id,'more',t('home.storyOptions'),'plain'))).join('')}</section>`:''}
    ${db.templates.length ? `<section><div class="row"><h2>${e(t('home.myBooks'))}</h2>${button('library',t('home.seeAll'),'','text')}</div>
      ${db.templates.slice(0,3).map(bookRow).join('')}</section>`:''}
    ${empty?'':button('generate',t('home.generate'),'sparkle',latest?'secondary':'primary')}
   </div></div>${nav('home')}`
}

export function library(db) {
  return `<header class="brand"><h1>${e(t('library.title'))}</h1>${button('create',t('home.create'),'plus','outline')}</header>
    <div class="scroll"><div class="pad library stack">
    <div class="booktools">${button('generate',t('home.generate'),'sparkle')}${control('importBook','upload',t('library.import'),'secondary')}</div>
    ${db.templates.length ? `<section><h2>${e(t('home.myBooks'))}</h2>${db.templates.map(bookRow).join('')}</section>`
      : `<p>${e(t('library.empty'))}</p>`}
    </div></div>${nav('library')}`
}
export function info(book) {
  return `${heading(t('info.title'),'back',control('remove:'+book.id,'trash',t('common.delete'),'plain'))}
    <div class="scroll"><article class="pad stack details">
    <div><span class="over">${e(book.genre || t('info.title'))}${book.adult?' · 18+':''}</span><h1>${e(book.title)}</h1></div>
    <p class="synopsis">${e(book.premise)}</p>
    ${button('start:'+book.id,t('info.start'),'book')}
    ${button('edit:'+book.id,t('info.edit'),'edit','secondary')}
    ${button('refine:'+book.id,t('info.refine'),'sparkle','secondary')}
    ${book.brief?`<section><h3>${e(t('info.briefTitle'))}</h3><p>${e(book.brief)}</p>
      ${button('variant',t('info.variant'),'retry','text')}</section>`:''}
    ${book.hero?`<section><h3>${e(t('info.heroTitle'))}</h3><p>${e(book.hero)}</p></section>`:''}
    ${book.people?.length?`<section><h3>${e(t('info.peopleTitle'))}</h3><p>${book.people.map(p=>e(p.name)).join(' · ')}</p></section>`:''}
    <section><h3>${e(t('info.paceTitle'))}</h3><p>${e(rhythms[book.pace][0])}</p></section>
    ${button('exportBook',t('info.export'),'download','text')}
    ${book.brief?`<p class="hint">${e(t('info.exportHint'))}</p>`:''}</article></div>`
}
const fallback = {
  text:['deepseek-v4.1-flash-1214-uncensored','kimi-k3.1-pro-uncensored','glm-5.3-flash-uncensored',
    'qwen4-35b-a3b-uncensored','muse-glimmer-1.5-30b-uncensored','inkling-2-small-uncensored'],
  image:['z-image-turbo','qwen-image','qwen-image-3-uncensored','hidream-o1-dev','juggernaut-xl','wai-illustrious','noobai-xl']
}
fallback.book = fallback.text
fallback.novelai = novelaiModels
export function modelOptions(key, value, ids=fallback[key]) {
  const values = new Set([models[key], ...(ids ?? []), value])
  return [...values].filter(Boolean).map(id=>
    `<option value="${e(id)}" ${id===value?'selected':''}>${e(id)}</option>`).join('') +
    `<option value="" ${value?'':'selected'}>${e(t('settings.modelOther'))}</option>`
}
function picker(key, label, value, ids) {
  return `<div><label class="field"><span>${e(label)}</span>
    <select id="${key}" data-model>${modelOptions(key,value,ids)}</select></label>
    <div hidden>${field(key+'Id',t('settings.customModelId'),'',120,0,models[key])}</div></div>`
}
function formatSize(value) {
  if (!Number.isFinite(value)) return ''
  if (value < 1024) return t('units.bytes',{n:Math.round(value)})
  return t('units.kilobytes',{n:(value/1024).toLocaleString(locale(),{maximumFractionDigits:1})})
}
export function updateError(code) {
  return hasMessage('error.'+code) ? t('error.'+code) : t('error.generic')
}
function updatePanel(update={}) {
  const current=update.current, latest=update.latest, phase=update.phase||'idle'
  const version=current?.versionName && current?.versionCode
    ? t('settings.updatesVersion',{version:current.versionName,code:current.versionCode})
    : t('settings.updatesUnknown')
  let status='', progress='', actions=''
  if (phase==='checking') status=t('update.checking')
  else if (phase==='available' && latest) status=t('update.available',{version:latest.versionName,code:latest.versionCode})
  else if (phase==='upToDate') status=t('update.upToDate')
  else if (phase==='downloading') {
    const received=update.progress?.received||0
    const total=update.progress?.total||latest?.size||0
    const percent=total>0?Math.min(100,Math.floor(received/total*100)):null
    status=percent===null?t('update.downloadingIndeterminate'):t('update.downloading',{percent})
    if (total>0) status+=' · '+t('update.size',{done:formatSize(received),total:formatSize(total)})
    progress=`<progress class="updateBar" max="100" value="${percent??0}"></progress>`
  }
  else if (phase==='installing') status=t('update.installing')
  else if (phase==='installed') status=t('update.installed')
  else if (phase==='cancelled') status=t('update.cancelled')
  if (update.error) status=updateError(update.error)
  if (phase==='downloading') {
    actions=button('updateCancel',t('update.cancel'),'close','secondary')
  } else if (!['checking','installing'].includes(phase)) {
    const canApply=latest && (latest.versionCode||0) > (current?.versionCode||0) &&
      ['available','cancelled','error'].includes(phase)
    if (canApply) {
      actions=(phase==='error'?button('updateApply',t('update.retry'),'download'):button('updateApply',t('update.apply'),'download'))+
        (phase==='available'?button('updateCheck',t('update.check'),'retry','text'):'')
    } else {
      actions=button('updateCheck',t('update.check'),'download','secondary')
    }
  }
  return `<section class="panel stack" id="updates">
    <h2>${e(t('settings.updatesTitle'))}</h2>
    <p class="hint" id="updateVersion">${e(version)}</p>
    ${progress}
    ${status?`<div id="updateStatus" role="status">${e(status)}</div>`:''}
    <div class="updateActions">${actions}</div>
    <p class="hint">${e(t('settings.updatesHint'))}</p>
    <p class="hint">${e(t('settings.updatesPrivacy'))}</p>
  </section>`
}
export function settings(db, saved, status, back, catalog={}, update={}, novelaiSaved=false) {
  const art=db.art ?? defaultArt
  const language=getLanguage()
  const provider=db.imageProvider==='novelai'?'novelai':'openuncensored'
  return `${back?heading(t('settings.title')):`<header class="brand"><h1>${e(t('settings.title'))}</h1></header>`}
  <div class="scroll"><div class="pad stack settings">
    <section class="panel stack">
      <div class="row"><h2>OpenUncensored</h2>${icon('key')}</div>
      <div id="status" role="status" class="${status.good?'positive':''}">${e(status.text || (saved?t('settings.keySaved'):t('settings.keyMissing')))}</div>
      ${saved ? button('check',t('settings.check'),'retry')+`<div class="row">${button('key',t('settings.replaceKey'),'','text')+button('clear',t('settings.clear'),'','text danger')}</div>`
      :button('key',t('settings.enterKey'),'key')}
      <p class="hint">${e(t('settings.keyHint'))}</p>
    </section>
    <section class="panel stack" id="imageProviderPanel">
      <h3>${e(t('settings.imageProviderTitle'))}</h3>
      <label class="field"><span>${e(t('settings.imageProviderLabel'))}</span>
        <select id="imageProvider">
          <option value="openuncensored" ${provider==='openuncensored'?'selected':''}>${e(t('settings.imageProviderOpen'))}</option>
          <option value="novelai" ${provider==='novelai'?'selected':''}>${e(t('settings.imageProviderNovelai'))}</option>
        </select></label>
      <p class="hint">${e(t('settings.imageProviderHint'))}</p>
      ${provider==='novelai' ? `
        <div id="novelaiStatus" role="status" class="${novelaiSaved?'positive':''}">${e(novelaiSaved?t('settings.novelaiSaved'):t('settings.novelaiMissing'))}</div>
        ${novelaiSaved ? `<div class="row">${button('novelaiKey',t('settings.replaceNovelaiKey'),'','text')+button('novelaiClear',t('settings.clear'),'','text danger')}</div>`
          : button('novelaiKey',t('settings.enterNovelaiKey'),'key')}
        <p class="hint">${e(t('settings.novelaiHint'))}</p>
        <form id="novelaiOptions" class="stack">
          ${field('novelaiNegative',t('settings.novelaiNegativeLabel'),db.novelai?.negative || '',500,2,t('settings.novelaiNegativePlaceholder'))}
          <button type="submit" class="secondary">${e(t('settings.saveNovelai'))}</button>
        </form>`:''}
    </section>
    ${button('logs',t('settings.logs'),'list','secondary')}
    ${button('requests',t('settings.requests'),'pages','secondary')}
    <details class="panel"><summary>${e(t('settings.modelsTitle'))}</summary><form id="models" class="stack">
      ${picker('book',t('settings.bookModel'),db.models.book || models.book,catalog.book ?? catalog.text)}
      ${picker('text',t('settings.textModel'),db.models.text,catalog.text)}
      ${picker('image',t('settings.imageModel'),db.models.image,catalog.image)}
      <p class="hint">${e(t('settings.imageModelHint'))}</p>
      ${picker('novelai',t('settings.novelaiModel'),db.models.novelai || models.novelai,catalog.novelai)}
      <p class="hint">${e(t('settings.novelaiModelHint'))}</p>
      <div><p class="hint" id="catalog" role="status">${catalog.text && catalog.image?e(t('settings.catalogLoaded')):e(t('settings.catalogLocal')+(saved?'':t('settings.catalogConnect')))}</p>
      ${saved?button('catalog',t('settings.refreshLists'),'retry','text'):''}</div>
      <p class="hint">${e(t('settings.modelJsonHint'))}</p>
      <button type="submit" class="secondary">${e(t('settings.saveModels'))}</button>
      ${button('defaults',t('settings.defaultModels'),'','text')}</form></details>
    <section class="panel stack"><h3>${e(t('settings.styleTitle'))}</h3>
      <form class="stack" id="art">
        <label class="field"><span>${e(t('settings.styleLabel'))}</span><select id="preset">
        ${Object.entries(styles).map(([id,[label]])=>`<option value="${id}" ${art.preset===id?'selected':''}>${e(label)}</option>`).join('')}
        </select></label>
        ${field('details',t('settings.styleDetailsLabel'),art.details,320,3,t('settings.styleDetailsPlaceholder'))}
        <p class="hint">${e(t('settings.styleHint'))}</p>
        <button type="submit" class="secondary">${e(t('settings.saveStyle'))}</button>
        ${button('resetArt',t('settings.resetStyle'),'','text')}
      </form></section>
    <section class="panel stack" id="languagePanel">
      <h3>${e(t('settings.languageTitle'))}</h3>
      <label class="field"><span>${e(t('settings.languageLabel'))}</span><select id="language">
        ${languageOptions().map(({id,name})=>`<option value="${id}" ${language===id?'selected':''}>${e(name)}</option>`).join('')}
      </select></label>
      <p class="hint">${e(t('settings.languageHint'))}</p>
    </section>
    ${updatePanel(update)}
    <section class="stack"><h2>${e(t('settings.deviceTitle'))}</h2>
      <p class="hint">${e(t('settings.deviceHint'))}</p>
      ${button('export',t('settings.export'),'download','secondary')}
      ${button('import',t('settings.import'),'upload','secondary')}
    </section>
    </div></div>${back?'':nav('settings')}`
}
export const inputHints={}
for (const mode of ['auto','speech','action'])
  Object.defineProperty(inputHints, mode, { enumerable: true, get: () => t(`inputHint.${mode}`) })
export function chat(run, index, draft, working, error, saved, mode='auto') {
  const s = run.scenes[index]
  const history = index < replyIndex(run)
  const empty = !s.lines.length
  const busy = working ? `<div class="work monitor"><span class="spinner"></span><button type="button" data-act="liveLog"><b>${e(t('chat.workingLog',{text:working}))}</b><small data-live-trace>${e(t('activity.preparing'))}</small></button>${control('stop','close',t('activity.cancelRequest'),'plain')}</div>` : ''
  const warning = error ? `<div class="problem" role="alert">${e(error)}${control('dismiss','close',t('common.close'),'plain')}</div>`:''
  const composer = `<form id="composer">
    <div class="modes" role="group" aria-label="${e(t('chat.modeAria'))}">
      ${Object.entries(inputModes).map(([id,label])=>`<button type="button" data-act="mode:${id}" aria-pressed="${id===mode}">${e(label)}</button>`).join('')}
    </div>
    <div class="compose">
    <textarea id="draft" rows="1" maxlength="4000" aria-label="${e(t('chat.draftAria'))}" placeholder="${e(inputHints[mode])}">${e(draft)}</textarea>
    <button class="sendButton" type="submit" aria-label="${e(draft.trim()?t('chat.send'):t('chat.continue'))}">${draft.trim()?icon('send'):e(t('chat.continue'))+icon('next')}</button>
  </div></form>`
  return `<header class="reader">${control('home','back',t('chat.backStories'),'plain')}
    <button class="readerTitle" data-act="journal"><b>${e(run.spec.title)}</b><small>${e(t('chat.sceneMeta',{n:index+1,pace:rhythms[run.pace][0]}))}</small></button>
    ${control('logs','list',t('chat.logs'),'plain')+control('journal','book',t('chat.scenesMemory'),'plain')+control('rhythm','pace',t('chat.setPace'),'plain')}</header>
    <div class="scroll" id="thread"><div class="thread">
      <button data-act="journal" class="sceneTitle">${e(s.title)}</button>
      ${bubbles(s)}
      ${empty && !working ? `<p class="lead">${e(index ? s.memory.summary : run.spec.premise)}</p>`:''}
      ${!empty && !working && !history && index===0 && s.lines.length<=3 ? `<p class="gesture">${e(t('chat.gesture'))}</p>`:''}
    </div></div><footer>${warning}${busy || (history ? button('scene:'+(index+1),t('chat.nextScene'),'arrow') :
      !saved ? button('connect',t('chat.connect'),'key') :
      (run.pending ? `<p class="hint">${e(t('chat.longScene'))}</p>` : '')+composer)}</footer>`
}

export function journal(run, index, saved=false) {
  const current = run.scenes[index]
  const m = current.memory
  return `<div class="stack"><h2>${e(t('journal.title'))}</h2>
    ${button('reframe',t('journal.reframe'),'edit','secondary')}
    <p class="hint">${e(t(run.spec.adult?'journal.hintAdult':'journal.hintGeneral'))}</p>
    <div class="sceneList">${run.scenes.map((s,i) =>
      `<button data-act="scene:${i}" class="${i===index?'here':''}"><span>${i+1}</span>${e(s.title)}${icon('right')}</button>`).join('')}</div>
    ${index===run.scenes.length-1 && current.lines.length && saved ?
      (run.pending ? button('skipSummary',t('journal.skipSummary'),'arrow','secondary') :
        button('endScene',t('journal.endScene'),'next','secondary')) : ''}
    <h2>${e(t('journal.memoryTitle'))}</h2>
    <p class="memory">${e(m.summary||run.spec.premise)}</p>
    ${run.spec.hero?`<section><h3>${e(t('journal.heroTitle'))}</h3><p>${e(run.spec.hero)}</p></section>`:''}
    ${run.spec.cast || run.spec.people?.length || m.cast.length || run.profiles.length ? `<section><h3>${e(t('journal.peopleTitle'))}</h3>
      ${(run.spec.people||[]).map(c=>`<p><b>${e(c.name)}</b> · ${e(c.appearance)}</p>`).join('')}
      ${run.spec.cast?`<p>${e(run.spec.cast)}</p>`:''}
      ${m.cast.map(c=>`<p><b>${e(c.name)}</b> · ${e(c.appearance)} ${e(c.state)}</p>`).join('')}</section>`:''}
    ${run.profiles.length?`<section><h3>${e(t('journal.profilesTitle'))}</h3>${run.profiles.map(c=>`<p><b>${e(c.name)}</b> · ${e([c.appearance,c.personality,c.history,c.voice].filter(Boolean).join(' · '))}</p>`).join('')}</section>`:''}
    ${m.threads.length?`<section><h3>${e(t('journal.threadsTitle'))}</h3>${m.threads.map(th=>`<p>${e(th)}</p>`).join('')}</section>`:''}
    ${field('notes',t('journal.notesLabel'),run.notes,4000,3,t('journal.notesPlaceholder'))}
    ${button('pin',t('journal.pin'),'check')}
  </div>`
}
export const rhythmPanel = value => `<div class="stack"><h2>${e(t('rhythmPanel.title'))}</h2>${slider(value)}
  <p class="hint">${e(t('rhythmPanel.hint'))}</p>
  ${button('pace',t('rhythmPanel.apply'),'check')}</div>`
