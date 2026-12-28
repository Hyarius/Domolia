import { compose, IMAGE_LIMIT, defaultArt, styles, validArt } from './art.js'
import { beginTrace, openLogs, backFromLogs } from './logview.js'
import * as engine from './story.js'
import { blank, restore, save, validate, validModel, validLanguage, filePattern } from './library.js'
import { button, control, editForm, heading, e, icon, field, ideaForm, profileEditor, refinePanel } from './parts.js'
import { normalizePeople, bookFile, readBook, authorRequest, generatedBook, recoverBook, refineRequest } from './books.js'
import { example, inspect, templatePanel } from './requests.js'
import { kinds } from './traces.js'
import * as views from './views.js'
import { t, setLanguage, getLanguage, locale, hasMessage } from './i18n.js'
import { createUpdater } from './updates.js'

const $ = selector => document.querySelector(selector)
const app = $('#app'), sheet = $('#sheet')
const api = window.nativeCall
const describe = err => {
  const key='error.'+(err?.message || '')
  return hasMessage(key) ? t(key) : t('error.generic')
}
let db, page='home', previous='home', item, run, index=0, draft='', saved=false
let status={}, fromChat=false, working='', error='', operation, toastTimer, selected, editing=false, novelaiSaved=false
const emptyIdea=()=>({idea:'',adult:false,pace:2})
const ideaKey='domolia.author.draft'
let busy=false, idea=emptyIdea(), failedBook=null, recovering=false
function restoreIdea() {
  try {
    const saved=JSON.parse(localStorage.getItem(ideaKey))
    if (typeof saved?.idea==='string' && saved.idea.length<=6000 && typeof saved.adult==='boolean' &&
        [0,1,2,3,4].includes(saved.pace)) idea={idea:saved.idea,adult:saved.adult,pace:saved.pace}
  } catch { /* Continue with an in-memory draft. */ }
}
function rememberIdea() {
  idea={idea:$('#idea').value,adult:$('#adult').checked,pace:Number($('#pace').value)}
  try {
    if (idea.idea.trim()) localStorage.setItem(ideaKey,JSON.stringify(idea))
    else localStorage.removeItem(ideaKey)
  } catch { /* The form remains available even when storage is full. */ }
}
function clearIdea() {
  idea=emptyIdea()
  failedBook=null
  try { localStorage.removeItem(ideaKey) } catch { /* Storage is unavailable. */ }
}
let inputMode='auto', preview=null, imageSource=null
const catalog = {}
const lookups = new Map()
const find = id => db.templates.find(s=>s.id===id)
const imageProvider = () => db.imageProvider==='novelai' ? 'novelai' : 'openuncensored'
const imageModel = () => imageProvider()==='novelai'
  ? (db.models.novelai || engine.models.novelai)
  : db.models.image
const imageOptions = () => ({
  provider: imageProvider(),
  negative: imageProvider()==='novelai' ? (db.novelai?.negative || '') : ''
})
const updater = createUpdater(api, () => {
  if (page==='settings' && !sheet.open && !$('#logs').open) render('keep')
})
function applyLanguage(value) {
  setLanguage(value)
  document.documentElement.lang = getLanguage()
  sheet.setAttribute('aria-label', t('sheet.options'))
  $('#decline').textContent = t('common.cancel')
  $('#approve').textContent = t('review.approve')
  const logs = $('#logs')
  if (logs) logs.setAttribute('aria-label', t('logs.title'))
  api('language',{language:getLanguage()}).catch(()=>{})
}
async function changeLanguage(value) {
  if (!validLanguage(value) || value===getLanguage()) return
  const before=db.language
  db.language=value
  try {
    await save(validate(db))
    applyLanguage(value)
    render('top')
    notify(t('settings.languageSaved'))
  } catch (problem) {
    db.language=before
    notify(describe(problem))
    render('top')
  }
}
async function changeImageProvider(value) {
  if (!['openuncensored','novelai'].includes(value) || value===db.imageProvider) return
  const before=db.imageProvider
  db.imageProvider=value
  try {
    await save(validate(db))
    render('top')
  } catch (problem) {
    db.imageProvider=before
    notify(describe(problem))
    render('top')
  }
}
function notify(text) {
  const toast = $('#toast')
  clearTimeout(toastTimer)
  toast.textContent = text
  toast.hidden = false
  toastTimer = setTimeout(()=> {toast.hidden = true},4500)
}
function close() {
  preview=null
  imageSource=null
  if (sheet.open) sheet.close()
  sheet.replaceChildren()
}
function show(html,modal='') {
  sheet.className = modal
  sheet.innerHTML = control('close','close',t('common.close'),'sheetClose plain') + html
  sheet.showModal()
  sheet.scrollTop=0
}
function confirmAction(title,note,action,label) {
  show(`<div class="stack"><h2>${e(title)}</h2><p>${e(note)}</p>
    ${button(action,label,'check','secondary danger')+button('close',t('common.cancel'),'','text')}</div>`)
}
function resizeDraft() {
  const field = $('#draft')
  if (!field) return
  field.style.height='auto'
  field.style.height=Math.min(136,field.scrollHeight)+'px'
}
function editValues() {
  const form=new FormData($('#edit'))
  const active=page==='reframe'
  const tpl={...(active?run.spec:item),pace:Number($('#pace').value),adult:$('#adult').checked}
  if (!active) tpl.title=form.get('title').trim()
  for (const key of ['genre','brief','premise','hero','cast','direction']) tpl[key]=form.get(key).trim()
  tpl.people=normalizePeople(Array.from(document.querySelectorAll('#people .person')).map(person=>{
    const values=[...person.querySelectorAll('input, textarea')].map(f=>f.value.trim())
    const [name,appearance,personality,history,voice]=values
    if (!name) {person.open=true; person.querySelector('input').focus(); throw new Error('people')}
    return {name,appearance,personality,history,voice}
  }))
  return {tpl,active}
}
function render(position='keep') {
  close()
  const top = $('.scroll')?.scrollTop || 0
  if (page==='home') app.innerHTML=views.home(db)
  if (page==='library') app.innerHTML=views.library(db)
  if (page==='info') app.innerHTML=views.info(item)
  if (page==='generate') app.innerHTML=heading(t('generate.title'),'back',control('logs','list',t('chat.logs'),'plain'))+
    `<div class="scroll">${ideaForm(idea,saved,failedBook?.message)}</div>`
  if (page==='edit'||page==='reframe') {
    const active=page==='reframe'
    const refine=!active && editing ? `<div class="refineWrap">${refinePanel()}</div>` : ''
    app.innerHTML=heading(active?t('edit.reframeTitle'):editing?t('edit.editTitle'):t('edit.newTitle'))+
      `<div class="scroll">${refine}${editForm(active?{...run.spec,pace:run.pace}:item,active)}</div>
      <footer><button class="primary" type="submit" form="edit">${icon('check')}${e(active?t('edit.applyStory'):t('edit.saveBook'))}</button></footer>`
  }
  if (page==='chat') app.innerHTML=views.chat(run,index,draft,working,error,saved,inputMode)
  if (page==='settings') app.innerHTML=views.settings(db,saved,status,fromChat,catalog,updater.state,novelaiSaved)
  resizeDraft()
  const scroll=$('.scroll')
  if (scroll) scroll.scrollTop=position==='bottom'?scroll.scrollHeight:position==='top'?0:top
}
function go(next,position='top') { page=next; error=''; render(position) }
function back() {
  if (review.open) { review.close(); return true }
  if (backFromLogs()) return true
  if (sheet.open) { close(); return true }
  if (busy) { notify(t('toast.busy')); return true }
  if (page==='home') return false
  if (page==='reframe'||(page==='settings' && fromChat)) go('chat','bottom')
  else if (page==='edit' && recovering) { recovering=false; go('generate') }
  else if (['edit','info','generate'].includes(page)) go(previous)
  else go('home')
  return true
}
window.domoliaBack=back
window.addEventListener('cancel-ai',event=>(lookups.get(event.detail) ?? operation)?.abort())
function openRun(r) {
  inputMode='auto'
  run=r
  engine.updateCheckpoint(run)
  index=engine.replyIndex(run)
  draft=''
  go('chat','bottom')
}

async function transaction(change) {
  const before = structuredClone(db)
  try {
    change()
    await save(validate(db))
  } catch (problem) {
    db=before
    if (run) run=db.runs.find(r=>r.id===run.id)
    throw problem
  }
}
function activity(text) {
  working=text
  if (page==='chat') render()
}
const review=$('#review')
const reviewKey='domolia.review'
function reviewMode() {
  let mode
  try { mode=localStorage.getItem(reviewKey) }
  catch { return 'all' } // Fail closed if saved consent preferences are inaccessible.
  return mode==='all'?'all':'image'
}
function refreshExample() {
  const kind=$('#requestKind').value
  const {op,body}=example(kind,db,$('#requestAudience').value==='adult',Number($('#requestPace').value),$('#requestMode').value)
  $('#variants').hidden=!body
  $('#requestPace').closest('label').hidden=!['opening','turn','continue','follow','rewrite','next','resume'].includes(kind)
  $('#requestModeField').hidden=!['turn','rewrite'].includes(kind)
  $('#requestExample').innerHTML=inspect(op,body)
}
async function reviewRequest(kind,op,body) {
  $('#reviewTitle').textContent=kinds[kind]
  $('#reviewNote').textContent=kind==='director'
    ? t('review.noteDirector')
    : t('review.noteOther')
  $('#reviewBody').innerHTML=inspect(op,body)
  $('#reviewBody').scrollTop=0
  review.returnValue=''
  review.showModal()
  await new Promise(resolve=>review.addEventListener('close',resolve,{once:true}))
  $('#reviewBody').replaceChildren()
  if (review.returnValue!=='send') throw new Error('declined')
}
$('#decline').onclick=()=>review.close()
$('#approve').onclick=()=>review.close('send')

function unstructuredJsonStream(text) {
  let view=String(text ?? '').trimStart()
  if (!view) return false
  if (view.startsWith('<think')) {
    const close=view.indexOf('</think')
    if (close<0) return false
    view=view.slice(close+8).trimStart()
  }
  const start=view.search(/[{\[]/)
  return view.length>512 && (start<0 || start>512)
}
const jsonErrorKinds={book:'modelJson',refine:'modelJson',recap:'storyJson',turn:'storyJson',director:'modelJson',layout:'storyJson',verify:'storyJson'}
async function request(kind, op, body, accept=value=>value) {
  // Review the same object passed to the bridge. Declined calls never enter the journal.
  if (op==='chat' && reviewMode()==='all') await reviewRequest(kind,op,body)
  const trace=beginTrace(kind,op,body)
  let invalidJson=''
  const progress=event=>{
    trace.progress(event)
    if (!invalidJson && Object.hasOwn(jsonErrorKinds,kind) && event?.stage==='receiving' &&
        typeof event.text==='string' && unstructuredJsonStream(event.text)) {
      invalidJson=jsonErrorKinds[kind]
      operation.abort()
    }
  }
  try {
    const value=await api(op,body,operation.signal,progress)
    if (invalidJson) throw new Error(invalidJson)
    trace.received(value)
    const result=await accept(value)
    trace.end()
    return result
  } catch (problem) {
    if (invalidJson) { trace.end('modelJson'); throw new Error(invalidJson) }
    trace.end(problem.message || 'unknown')
    throw problem
  }
}
function updatePicker(key, value) {
  const select=$('#'+key)
  select.innerHTML=views.modelOptions(key,value,catalog[key])
  $('#'+key+'Id').closest('div').hidden=!!value
}
async function refreshCatalog() {
  const button=$('[data-act="catalog"]'), status=$('#catalog')
  if (!button || button.disabled) return
  button.disabled=true
  status.textContent=t('catalog.loading')
  const results=await Promise.all(['text','image'].map(async key=>{
    const route=key+'Models'
    const controller=new AbortController()
    const trace=beginTrace(route,route,{})
    lookups.set(trace.entry.id,controller)
    try {
      const result=await api(route,{},controller.signal,trace.progress)
      trace.received(result)
      const ids=[...new Set(result.ids.filter(validModel))].sort()
      if (!ids.length) throw new Error('format')
      if (button.isConnected) {
        catalog[key]=ids
        if (key==='text') catalog.book=ids
        updatePicker(key,$('#'+key).value)
        if (key==='text' && $('#book')) updatePicker('book',$('#book').value)
      }
      trace.end()
      return true
    } catch (problem) {
      trace.end(problem.message || 'unknown')
      return false
    } finally { lookups.delete(trace.entry.id) }
  }))
  button.disabled=false
  status.textContent=!results[0]&&!results[1]?t('catalog.failedBoth'):
    !results[0]?t('catalog.failedText'):!results[1]?t('catalog.failedImages'):t('catalog.updated')
}
async function recap() {
  activity(t('activity.narratorRecaps'))
  await request('recap','chat',engine.recapRequest(run,db.models.text),
    result=>transaction(()=>engine.finishScene(run,result.text)))
}
async function send(input) {
  if (index<engine.replyIndex(run)) return
  // Save a successful checkpoint before narration so retries cannot pay for it twice.
  if (run.pending) await recap()
  const firstReply=engine.last(run).lines.length+(input?1:0)
  activity(t('activity.narratorWrites'))
  if (input) {
    $('.thread').insertAdjacentHTML('beforeend',`<div class="line mine"><div class="bubble"><span class="by">${e(t('role.player'))}</span><span class="speech">${e(input)}</span></div></div>`)
    $('#thread').scrollTop=$('#thread').scrollHeight
  }
  const turn=await request('turn','chat',engine.narratorRequest(run,input,db.models.text,inputMode),
    result=>engine.readTurn(result.text,run))
  await transaction(()=>engine.applyTurn(run,input,turn,inputMode))
  index=run.scenes.length-1
  draft=''
  inputMode='auto'
  working=''
  render('bottom')
  // Keep the start of a long reply in view, especially at the reading preset.
  const first=$('.thread').querySelectorAll('[data-line]')[firstReply]
  first?.scrollIntoView({block:'start'})
}
async function rewrite() {
  const alt=engine.alternative(run,selected)
  if (!alt) throw new Error('anchor')
  const revision={discarded:alt.avoid,direction:$('#revision').value.trim() || 'Try a different, more specific reaction.'}
  activity(t('activity.rewrite'))
  const body=engine.narratorRequest(alt.run,alt.input,db.models.text,alt.mode,revision)
  const turn=await request('turn','chat',body,result=>engine.readTurn(result.text,alt.run))
  engine.applyTurn(alt.run,alt.input,turn,alt.mode)
  return {candidate:alt.run,lines:turn.lines}
}
function showAlternative(result) {
  preview=result.candidate
  const scene=engine.last(run)
  const original=scene.lines.slice(scene.lastTurn.offset).filter(l=>l.role==='story')
  show(`<div class="stack"><h2>${e(t('alternative.title'))}</h2>
    <details class="panel"><summary>${e(t('alternative.compare'))}</summary>
      ${original.map(l=>`<p><b>${e(l.speaker)}</b><br>${e(l.text)}</p>`).join('')}</details>
    ${result.lines.map(l=>`<p><b>${e(l.speaker)}</b><br>${e(l.text)}</p>`).join('')}
    ${button('acceptRewrite',t('alternative.accept'),'check')}
    ${button('close',t('alternative.keep'),'','secondary')}</div>`)
}
function imageContext() {
  const lines=run.scenes[index].lines
  const anchor=lines.findIndex(line=>line.id===selected)
  if (anchor<0) return ''
  const passage=lines.slice(0,anchor+1).reverse()
  return `<details class="panel passage"><summary>${e(t('image.comparePassage'))}</summary>
    <p class="hint">${e(t('image.compareHint'))}</p>
    ${passage.map(l=>`<p><b>${e(l.speaker)}</b><br>${e(l.text)}</p>`).join('')}</details>`
}

function imageEditor(source={},reason='') {
  imageSource=source
  show(`<form id="manualImage" class="inspector"><div class="stack imageFields"><h2>${e(source.description?t('image.titleValidate'):t('image.titleDescribe'))}</h2>
    ${reason?`<p role="alert">${e(reason)}</p>`:''}
    <p class="hint">${e(t('image.hintSentTo',{model:imageModel()}))}</p>
    ${imageContext()}
    ${field('description',t('image.descriptionLabel'),source.description,3000,4,t('image.descriptionPlaceholder'),true)}
    ${field('imageDetails',t('image.detailsLabel'),source.details,3000,3,t('image.detailsPlaceholder'))}
    ${field('imageShot',t('image.shotLabel'),source.shot,3000,2,t('image.shotPlaceholder'))}
    <div id="imagePreview" class="stack"></div>
    <p class="hint">${e(t('image.promptStoredHint'))}</p></div>
    <div class="imageActions"><small id="imageCount" role="status"></small>
    <button class="primary" type="submit">${icon('image')}${e(t('image.generate'))}</button>
    ${button('close',t('common.cancel'),'','text')}</div></form>`,'imageDialog')
  updateImage()
}
function updateImage() {
  const prompt=$('#description').value.trim()
  const shot=$('#imageShot').value.trim()
  const details=$('#imageDetails').value.trim()
  const unchanged=details===(imageSource.details || '') && (details!=='' || prompt===imageSource.description)
  const identities=unchanged?imageSource.identities:[]
  const plan=prompt?compose({prompt,shot,details,identities},imageModel(),run.spec.adult,db.art,imageOptions()):null
  const view=$('#imagePreview')
  const expanded=[...view.querySelectorAll('details')].map(d=>d.open)
  view.innerHTML=plan?.payload?inspect(imageProvider()==='novelai'?'novelaiImage':'image',plan.payload):''
  view.querySelectorAll('details').forEach((d,i)=>{if (i<expanded.length) d.open=expanded[i]})
  const count=$('#imageCount')
  count.classList.toggle('danger',!!plan?.overflow)
  count.textContent=plan?.overflow?t('image.overflow',{n:plan.overflow,length:plan.length,limit:IMAGE_LIMIT}):
    plan?t('image.counterReady',{length:plan.length,limit:IMAGE_LIMIT}):t('image.paidNoText')
  $('#manualImage button[type=submit]').disabled=!plan?.payload
  return plan?.payload?plan:null
}
function viewPicture(file) {
  const picture=run.scenes[index].pictures.find(p=>p.file===file)
  if (!picture) return
  selected=picture.anchor
  show(`<img src="pictures/${file}" alt="${e(t('image.zoomAlt'))}">
    <div class="stack">
    ${saved?`<p class="hint">${e(t(picture.description?'image.originalWithPrompt':'image.originalWithoutPrompt'))}</p>
      ${picture.description?button('reuse:'+file,t('image.reuse'),'retry'):''}
      ${button('illustrate',t('image.newPromptPaid'),'feather','secondary')}`:
      button('connect',t('line.connect'),'key')}
    </div>`,'zoom')
}
async function prepareIllustration(current,anchor) {
  activity(t('activity.compose'))
  try {
    const direction=await request('director','chat',
      engine.directorRequest(run,current,anchor,db.models.text,db.art),
      result=>engine.readDirection(result.text))
    activity(t('activity.layout'))
    const layout=await request('layout','chat',
      engine.layoutRequest(run,current,anchor,direction,db.models.text),
      result=>engine.readLayout(result.text))
    activity(t('activity.verify'))
    const verified=await request('verify','chat',
      engine.verifyRequest(run,current,anchor,direction,layout,db.models.text,db.art),
      result=>engine.readDirection(result.text))
    return engine.illustrationPlan(JSON.stringify(verified),imageModel(),run.spec.adult,db.art,run,current,imageOptions())
  } catch (problem) {
    // The journal retains the original provider error. Only adjust the UI at this stage.
    if (problem.message==='length') throw new Error('directorLength')
    if (['empty','format','modelJson','storyJson'].includes(problem.message)) throw new Error('directorFormat')
    throw problem
  }
}
async function illustrate({payload,reference}) {
  const current=run.scenes[index]
  const anchor=selected
  if (!current.lines.some(line=>line.id===anchor)) throw new Error('anchor')
  activity(t('activity.illustrating'))
  const op=imageProvider()==='novelai'?'novelaiImage':'image'
  const {file}=await request('image',op,payload,result=>{
    if (!filePattern.test(result.file)) throw new Error('picture')
    return result
  })
  try { await transaction(()=>current.pictures.push({anchor,file,...reference})) }
  catch (err) { await api('unlink',{file}); throw err }
  return file
}
function selectLine(id) {
  if (busy || sheet.open || page!=='chat') return
  selected=id
  const scene=run.scenes[index]
  const line=scene.lines.find(l=>l.id===id)
  if (!line) return
  const person=line.role==='story' && !engine.isNarrator(line.speaker)
  show(`<div class="stack"><h2>${e(person?line.speaker:scene.title)}</h2>
    <p class="quote">${e(line.text.slice(0,400))}${line.text.length>400?'…':''}</p>
    ${person?button('profile',t('profile.edit'),'edit','secondary'):''}
    ${saved && index===run.scenes.length-1 && engine.alternative(run,id)?
      button('revision',t('line.revision'),'retry','secondary'):''}
    ${button('connect',t('line.style',{style:styles[(db.art ?? defaultArt).preset][0]}),'settings','text')}
    <p>${e(t('line.illustrateHint'))}</p>
    ${saved?button('illustrate',t('line.preparePrompt'),'feather')+button('describeImage',t('line.describeImage'),'edit','text'):
      button('connect',t('line.connect'),'key')}</div>`)
}
async function checkKey() {
  status={text:t('key.checking')}
  render()
  try {
    const {balance}=await request('credits','credits',{},value=>{
      if (!Number.isFinite(value.balance)) throw new Error('format')
      return value
    })
    const amount=balance.toLocaleString(locale(),{maximumFractionDigits:4,minimumFractionDigits:2})
    status={good:balance>0,text:t('key.valid',{amount})+(balance<=0?t('key.exhausted'):'')}
  } catch (err) {status={text:describe(err)}}
  render()
}
async function action(command) {
  const [op,id]=command.split(':')
  if (op==='logs'||op==='liveLog') return openLogs(op==='liveLog')
  if (op==='stop') { operation?.abort(); return }
  if (op==='close') { close(); return }
  if (op==='updateCheck') return updater.check()
  if (op==='updateApply') return updater.apply()
  if (op==='updateCancel') return updater.cancel()
  if (busy) return
  if (op==='back') return back()
  if (op==='mode' && Object.hasOwn(engine.inputModes,id)) {
    inputMode=id
    for (const button of document.querySelectorAll('.modes button'))
      button.setAttribute('aria-pressed',String(button.dataset.act===command))
    $('#draft').placeholder=views.inputHints[id]
    return $('#draft').focus()
  }
  if (op==='requests') {
    show(templatePanel(reviewMode()))
    return refreshExample()
  }
  if (op==='describeImage') return imageEditor()
  if (op==='reuse') {
    const source=run.scenes[index].pictures.find(p=>p.file===id && p.anchor===selected)
    if (source?.description) imageEditor(source)
    return
  }
  const plan=op==='manualImage'?updateImage():null
  if (op==='manualImage' && !plan) return $('#description').focus()
  if (op==='revision') {
    return show(`<div class="stack"><h2>${e(t('alternative.title'))}</h2>
      <p>${e(t('alternative.intro'))}</p>
      ${field('revision',t('alternative.directionLabel'),'',1500,3,t('alternative.directionPlaceholder'))}
      ${button('rewrite',t('alternative.propose'),'retry')}</div>`)
  }
  if (op==='catalog') return refreshCatalog()
  if (op==='home'||op==='library') {fromChat=false; return go(op)}
  if (op==='settings'||op==='connect') {fromChat=op==='connect'; return go('settings')}
  if (op==='generate'||op==='variant') {
    recovering=false
    if (op==='variant') { failedBook=null; idea={idea:item.brief,adult:item.adult,pace:item.pace} }
    previous=page==='home'?'home':'library'
    return go('generate')
  }
  if (op==='clearIdea') return confirmAction(t('confirm.clearIdeaTitle'),t('confirm.clearIdeaNote'),'clearIdeaOK',t('confirm.clearIdeaAction'))
  if (op==='clearIdeaOK') { clearIdea(); return render('top') }
  if (op==='recoverBook') {
    rememberIdea()
    item=recoverBook(failedBook?.raw,idea)
    editing=false; recovering=true
    return go('edit')
  }
  if (op==='reframe') return go('reframe')
  if (op==='addPerson') {
    if (document.querySelectorAll('.person').length>=12) return notify(describe(new Error('people')))
    $('#people').insertAdjacentHTML('beforeend',profileEditor())
    $('#people .person:last-child input').focus()
    return
  }
  if (op==='info') {previous=page; item=find(id); return go('info')}
  if (op==='create'||op==='edit') {
    if (page!=='info') previous=page
    recovering=false
    const base=op==='edit'?find(id):null
    editing=!!base
    item=base?{...base}:blank()
    return go('edit')
  }
  if (op==='refine') {
    if (page!=='info') previous=page
    recovering=false
    editing=true
    item=find(id)
    go('edit')
    $('#refineInstruction')?.focus()
    return
  }
  if (op==='run') return openRun(db.runs.find(r=>r.id===id))
  if (op==='manage') {
    const r=db.runs.find(s=>s.id===id)
    return show(`<div class="stack"><h2>${e(r.spec.title)}</h2>${button('run:'+id,t('manage.resume'),'book')}
      ${button('erase:'+id,t('manage.erase'),'trash','secondary danger')}</div>`)
  }
  if (op==='remove') return confirmAction(t('confirm.removeBookTitle'),t('confirm.removeBookNote'),'removeOK:'+id,t('confirm.removeBookAction'))
  if (op==='erase') return confirmAction(t('confirm.eraseStoryTitle'),t('confirm.eraseStoryNote'),'eraseOK:'+id,t('confirm.eraseStoryAction'))
  if (op==='dismiss') {error=''; return render()}
  if (op==='profile') {
    const name=run.scenes[index].lines.find(l=>l.id===selected).speaker
    const profile=engine.profileFor(run,name)
    const memory=run.scenes[index].memory.cast.find(c=>engine.fold(c.name)===engine.fold(name))
    const speaker=engine.isNarrator(name)?t('role.narrator'):name
    return show(`<form id="profileForm" class="stack"><h2>${e(speaker)}</h2>
      <p class="hint">${e(t('profile.hint'))}</p>
      ${memory?'<p>'+e(memory.state)+'</p>':''}
      ${Object.entries(engine.profileFields).map(([key,label])=>field(key,label,profile[key],1800,3,t('profile.placeholder'))).join('')}
      <button class="primary" type="submit">${icon('check')}${e(t('profile.save'))}</button></form>`)
  }
  if (op==='rhythm') return show(views.rhythmPanel(run.pace))
  if (op==='journal') return show(views.journal(run,index,saved))
  if (op==='endScene') return confirmAction(t('confirm.endSceneTitle'),t('confirm.endSceneNote'),'recap',t('confirm.endSceneAction'))
  if (op==='skipSummary') return confirmAction(t('confirm.skipSummaryTitle'),t('confirm.skipSummaryNote'),'skipCheckpoint',t('confirm.skipSummaryAction'))
  if (op==='zoom' && filePattern.test(id)) return viewPicture(id)
  if (op==='clear') return confirmAction(t('confirm.clearKeyTitle'),t('confirm.clearKeyNote'),'clearOK',t('confirm.clearKeyAction'))
  if (op==='novelaiClear') return confirmAction(t('confirm.clearNovelaiTitle'),t('confirm.clearNovelaiNote'),'novelaiClearOK',t('confirm.clearNovelaiAction'))
  if (op==='import') return confirmAction(t('confirm.importTitle'),t('confirm.importNote'),'importOK',t('confirm.importAction'))
  busy=true
  operation=new AbortController()
  let picture, bookReply, replacement, directionFailure, prepared
  error=''
  try {
    if (op==='novelaiKey') {
      novelaiSaved=(await api('key',{provider:'novelai'})).saved
      render()
      return
    }
    if (op==='authorKey'||op==='write'||op==='writeSimple') {
      rememberIdea()
      if (op==='authorKey') {
        saved=(await api('key')).saved
        status={}
        return render()
      }
      if (!idea.idea.trim()) return notify(t('toast.describeIdea'))
      const form=$('#author')
      for (const element of form.elements) element.disabled=true
      form.setAttribute('aria-busy','true')
      form.insertAdjacentHTML('beforeend',`<div class="work monitor"><span class="spinner"></span><button type="button" data-act="liveLog"><b>${e(t('activity.bookMonitor'))}</b><small data-live-trace>${e(t('activity.preparing'))}</small></button>${control('stop','close',t('activity.cancelRequest'),'plain')}</div>`)
      form.querySelector('.work').scrollIntoView()
      const body=authorRequest(idea.idea,idea.adult,db.models.book || engine.models.book,op==='writeSimple')
      const tpl=await request('book','chat',body,answer=>{
        bookReply=answer.text
        return generatedBook(bookReply,idea.adult,idea.pace,idea.idea)
      })
      await transaction(()=>db.templates.unshift(tpl))
      item=tpl; previous='library'; clearIdea(); go('info')
    } else if (op==='rewrite') {
      replacement=await rewrite()
    } else if (op==='acceptRewrite' && preview) {
      const chosen=preview
      close()
      await transaction(()=>{
        db.runs[db.runs.indexOf(run)]=chosen
        run=chosen
      })
      render('bottom')
    } else if (op==='exportBook') {
      await api('bookOut',{document:bookFile(item)})
      notify(t('toast.bookExported'))
    } else if (op==='importBook') {
      recovering=false
      const tpl=readBook((await api('bookIn')).document)
      item=tpl; previous='library'; editing=false; go('edit')
      notify(t('toast.checkBook'))
    } else if (op==='start') {
      const r=engine.begin(find(id))
      await transaction(()=>db.runs.unshift(r))
      openRun(r)
      if (!r.scenes[0].lines.length && saved) await send('')
    } else if (op==='saveProfile') {
      const name=run.scenes[index].lines.find(l=>l.id===selected).speaker
      const values=Object.fromEntries(new FormData($('#profileForm')))
      await transaction(()=>engine.editProfile(run,name,values))
      notify(t('toast.profileSaved'))
    } else if (op==='refineAI') {
      const instruction=$('#refineInstruction').value.trim()
      if (!instruction) {
        $('#refineInstruction').focus()
        return notify(t('toast.describeChange'))
      }
      const trigger=$('[data-act="refineAI"]')
      if (trigger) { trigger.disabled=true; trigger.innerHTML=`<span class="spinner"></span>${e(t('activity.refining'))}` }
      const {tpl}=editValues()
      const body=refineRequest(tpl,instruction,db.models.book || engine.models.book)
      const refined=await request('refine','chat',body,answer=>generatedBook(answer.text,tpl.adult,tpl.pace,tpl.brief))
      item={...refined,id:item.id}
      render('top')
      notify(t('toast.refined'))
    } else if (op==='saveTemplate') {
      const {tpl,active}=editValues()
      if (!tpl.title || !tpl.premise) return notify(t('toast.needTitlePremise'))
      if (active) {
        await transaction(()=>{run.spec=tpl;run.pace=tpl.pace;run.updated=Date.now()})
        go('chat','bottom')
        return notify(t('toast.corrections'))
      }
      await transaction(()=>{ db.templates=[tpl,...db.templates.filter(s=>s.id!==tpl.id)] })
      if (recovering) { clearIdea(); recovering=false }
      item=tpl; previous='library'; go('info')
    } else if (op==='removeOK') {
      await transaction(()=>{ db.templates=db.templates.filter(tp=>tp.id!==id) })
      go('library')
    } else if (op==='eraseOK') {
      const pictures=db.runs.find(r=>r.id===id).scenes.flatMap(s=>s.pictures)
      await transaction(()=>{ db.runs=db.runs.filter(r=>r.id!==id) })
      go('home')
      for (const p of pictures) await api('unlink',{file:p.file})
    } else if (op==='key') {
      saved=(await api('key')).saved
      status={}
      if (saved) await checkKey()
    } else if (op==='check') await checkKey()
    else if (op==='clearOK') {saved=(await api('clear')).saved; status={}; render()}
    else if (op==='novelaiClearOK') {novelaiSaved=(await api('clear',{provider:'novelai'})).saved; render()}
    else if (op==='saveNovelai') {
      const negative=$('#novelaiNegative').value.trim()
      if (negative.length>500) return notify(describe(new Error('format')))
      await transaction(()=>{db.novelai={...(db.novelai||{}),negative}})
      notify(t('toast.novelaiSaved'))
    }
    else if (op==='saveModels'||op==='defaults') {
      const chosen=key=>$('#'+key).value || $('#'+key+'Id').value.trim()
      const pair=op==='defaults'?{...engine.models}:{text:chosen('text'),image:chosen('image'),book:chosen('book'),novelai:chosen('novelai')}
      if (!validModel(pair.text)||!validModel(pair.image)||!validModel(pair.book)||!validModel(pair.novelai)) return notify(t('toast.invalidModel'))
      await transaction(()=>{db.models=pair})
      for (const key of ['book','text','image','novelai']) {
        updatePicker(key,pair[key])
        $('#'+key+'Id').value=''
      }
      // Keep the static NovelAI list available after a re-render.
      notify(t('toast.modelsSaved'))
    } else if (op==='saveArt'||op==='resetArt') {
      const art=op==='resetArt'?{...defaultArt}:{preset:$('#preset').value,details:$('#details').value.trim()}
      if (!validArt(art)) {
        $('#details').focus()
        return notify(t('toast.describeStyle'))
      }
      await transaction(()=>{db.art=art})
      $('#preset').value=art.preset
      $('#details').value=art.details
      notify(t('toast.styleSaved'))
    } else if (op==='pace'||op==='pin') {
      await transaction(()=>{
        if (op==='pace') run.pace=Number($('#pace').value)
        else run.notes=$('#notes').value.trim()
      })
      render(); notify(op==='pace'?t('toast.paceUpdated'):t('toast.factsSaved'))
    } else if (op==='scene') {
      index=Number(id); render('top')
    } else if (op==='continue'||op==='send') await send(op==='send'?draft.trim():'')
    else if (op==='recap') await recap()
    else if (op==='skipCheckpoint') await transaction(()=>engine.skipCheckpoint(run))
    else if (op==='illustrate') prepared=await prepareIllustration(run.scenes[index],selected)
    else if (op==='manualImage') picture=await illustrate(plan)
    else if (op==='export') {
      await api('export',{library:db})
      notify(t('toast.libraryExported'))
    } else if (op==='importOK') {
      close()
      const before=db.runs.flatMap(r=>r.scenes.flatMap(s=>s.pictures))
      const next=validate((await api('import')).library)
      if (!next.language) next.language=getLanguage()
      if (!next.models.book) next.models.book=engine.models.book
      if (!next.models.novelai) next.models.novelai=engine.models.novelai
      if (!next.imageProvider) next.imageProvider='openuncensored'
      if (!next.novelai) next.novelai={negative:''}
      await transaction(()=>{db=next})
      if (next.language!==getLanguage()) applyLanguage(next.language)
      for (const p of before) await api('unlink',{file:p.file})
      fromChat=false; go('home'); notify(t('toast.libraryRestored'))
    }
  } catch (problem) {
    const message=['declined','cancel'].includes(problem.message)?'':describe(problem)
    if (page==='generate' && (op==='write'||op==='writeSimple') && message) {
      const reason=({book:t('book.errorBook'),people:t('book.errorPeople'),length:t('book.errorLength')})[problem.message] || message
      failedBook={message:reason,raw:bookReply}
    } else if (op==='illustrate' && ['directorLength','directorFormat'].includes(problem.message) && !$('#logs').open) {
      directionFailure=message
    } else if (page==='chat') error=message
    else if (message) notify(message)
  } finally {
    busy=false; operation=null; working=''
    const refineTrigger=$('[data-act="refineAI"]')
    if (refineTrigger && refineTrigger.disabled) {
      refineTrigger.disabled=false
      refineTrigger.innerHTML=icon('sparkle')+e(t('refine.button'))
    }
    if (page==='generate' && $('#author').hasAttribute('aria-busy')) {
      render()
      if (failedBook) $('#authorError').scrollIntoView({block:'center'})
    }
    if (page==='chat') {
      render()
      if (replacement) showAlternative(replacement)
      if (directionFailure) imageEditor({},directionFailure)
      if (prepared) imageEditor(prepared.reference)
      if (plan && !picture) imageEditor(plan.reference,error || t('image.interrupted'))
      if (picture) {
        const image=app.querySelector(`[data-act="zoom:${picture}"]`)
        image?.scrollIntoView({block:'center'})
      }
    }
  }
}

document.addEventListener('toggle',({target})=>{
  if (target.open && target.querySelector('#models') && saved && (!catalog.text || !catalog.image)) refreshCatalog()
},true)
document.addEventListener('change',({target})=>{
  if (target.id==='reviewMode') {
    try { localStorage.setItem(reviewKey,target.value) }
    catch { target.value=reviewMode(); notify(t('error.storage')) }
    return
  }
  if (target.id==='language') return changeLanguage(target.value)
  if (target.id==='imageProvider') return changeImageProvider(target.value)
  if (target.matches('#sheet .inspector select')) return refreshExample()
  if (!target.matches('[data-model]')) return
  const custom=$('#'+target.id+'Id')
  custom.closest('div').hidden=!!target.value
  if (!target.value) custom.focus()
})
document.addEventListener('submit', event=>{
  event.preventDefault()
  const op={author:'write',manualImage:'manualImage',profileForm:'saveProfile',edit:'saveTemplate',composer:'send',models:'saveModels',art:'saveArt',novelaiOptions:'saveNovelai'}[event.target.id]
  if (op) action(op)
})
document.addEventListener('input', ({target})=>{
  if (target.closest('#manualImage') && !busy) return updateImage()
  if (target.closest('#author') && !busy) {
    rememberIdea()
    if (target.id==='idea' && failedBook) {
      failedBook=null
      $('#authorError').replaceChildren()
    }
  }
  if (target.closest('.person') && target.name.endsWith('name'))
    target.closest('.person').querySelector('summary').textContent=target.value||t('field.newPerson')
  if (target.id==='draft') {
    draft=target.value
    const send=$('.sendButton')
    send.innerHTML=draft.trim()?icon('send'):e(t('chat.continue'))+icon('next')
    send.setAttribute('aria-label',draft.trim()?t('chat.send'):t('chat.continue'))
    resizeDraft()
  }
  if (target.id==='pace') {
    $('#paceLabel').textContent=engine.rhythms[target.value][0]
    $('#paceHint').textContent=engine.rhythms[target.value][1]
  }
})
let hold
function release() {clearTimeout(hold?.timer); hold=null}
document.addEventListener('pointerdown', event=>{
  const line=event.target.closest('[data-line]')
  if (!line) return
  release()
  hold={x:event.clientX,y:event.clientY,timer:setTimeout(()=>selectLine(line.dataset.line),500)}
})
document.addEventListener('pointermove',event=>{
  if (hold && Math.hypot(event.clientX-hold.x,event.clientY-hold.y)>9) release()
})
for (const name of ['pointerup','pointercancel','scroll']) document.addEventListener(name,release,true)
document.addEventListener('contextmenu',event=>{
  const line=event.target.closest('[data-line]')
  if (line) {event.preventDefault();release();selectLine(line.dataset.line)}
})
document.addEventListener('click', event=>{
  const control=event.target.closest('[data-act]')
  if (control?.dataset.act==='dropPerson') control.closest('.person').remove()
  else if (control) action(control.dataset.act)
  else if (event.target===sheet && event.clientY<sheet.getBoundingClientRect().top) close()
  else if (event.detail===0 && event.target.closest('[data-line]')) selectLine(event.target.closest('[data-line]').dataset.line)
})
async function init() {
  try {
    db=await restore()
    if (!db.language) db.language='fr'
    if (!db.models.book) db.models.book=engine.models.book
    if (!db.models.novelai) db.models.novelai=engine.models.novelai
    if (!db.imageProvider) db.imageProvider='openuncensored'
    if (!db.novelai) db.novelai={negative:''}
    applyLanguage(db.language)
    restoreIdea()
    render()
    updater.init()
    const access=await api('status')
    saved=access.saved
    novelaiSaved=!!access.novelai
    if (page==='settings'||page==='chat') render()
  } catch (problem) {
    if (db) notify(describe(problem))
    else app.textContent=describe(problem)
  }
}
init()
