import { compose, IMAGE_LIMIT, defaultArt, styles, validArt } from './art.js'
import { beginTrace, openLogs, backFromLogs } from './logview.js'
import * as engine from './story.js'
import { blank, restore, save, validate, validModel, filePattern } from './library.js'
import { button, control, editForm, heading, e, icon, field, ideaForm, profileEditor } from './parts.js'
import { normalizePeople, bookFile, readBook, authorRequest, generatedBook, recoverBook } from './books.js'
import { example, inspect, templatePanel } from './requests.js'
import { kinds } from './traces.js'
import * as views from './views.js'

const $ = selector => document.querySelector(selector)
const app = $('#app'), sheet = $('#sheet')
const api = window.nativeCall
const errors = {
  people:'Donne un nom unique à chaque personnage. Un livre peut en contenir 12.',
  book:'Livre incomplet ou au mauvais format. Vérifie le fichier ou relance la génération.',
  empty:'Le modèle n’a renvoyé aucun texte. Essaie un autre modèle dans les réglages.',
  filtered:'Le fournisseur a refusé la génération. Aucun contenu n’a été ajouté.',
  profiles:'Limite de 24 fiches personnalisées par histoire atteinte.',
  key:'Saisis ta clé OpenUncensored dans les réglages.',
  vault:'Clé inaccessible. Efface-la puis saisis-la à nouveau.',
  device:'Le service Android est indisponible. Relance Domolia et mets à jour Android System WebView.',
  dns:'Adresse introuvable. Vérifie le réseau et le DNS.',
  tls:'La connexion sécurisée a échoué.',
  connect:'Connexion au serveur refusée.',
  upstream:'Le fournisseur a interrompu la génération. Consulte le journal IA.',
  incomplete:'Flux interrompu. Le livre incomplet n’a pas été enregistré.',
  network:'Connexion impossible. Vérifie ton accès Internet.',
  timeout:'La réponse a pris trop de temps. Vérifie tes crédits avant de réessayer.',
  format:'Réponse du modèle illisible. Réessaie ou change de modèle dans les réglages.',
  hero:'Le narrateur a tenté de jouer ton rôle. Réessaie.',
  picture:'L’image reçue est illisible.', length:'Le modèle a atteint sa limite de réponse.',
  directorLength:'La description a atteint la limite du modèle de texte. Aucune image n’a été demandée.',
  directorFormat:'La description reçue est inutilisable. Aucune image n’a été demandée.',
  size:'La réponse ou la requête dépasse la taille permise.',
  archive:'Sauvegarde illisible ou incompatible. La bibliothèque est inchangée.',
  storage:'Échec de l’enregistrement. Vérifie le stockage disponible.',
  http401:'Clé refusée. Vérifie la clé enregistrée.', http403:'Accès refusé par OpenUncensored.',
  http402:'Crédits insuffisants sur cette clé.', http429:'Trop de demandes. Patiente avant de réessayer.',
  http400:'Demande refusée. Vérifie les modèles et les consignes.', http404:'Modèle ou service introuvable.',
  http422:'Paramètres refusés par le modèle.', http503:'Modèle momentanément indisponible.'
}
const describe = err => errors[err.message] || 'La demande a échoué. Vérifie tes réglages puis réessaie.'
let db, page='home', previous='home', item, run, index=0, draft='', saved=false
let status={}, fromChat=false, working='', error='', operation, toastTimer, selected, editing=false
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
  sheet.innerHTML = control('close','close','Fermer','sheetClose plain') + html
  sheet.showModal()
  sheet.scrollTop=0
}
function confirmAction(title,note,action,label) {
  show(`<div class="stack"><h2>${e(title)}</h2><p>${e(note)}</p>
    ${button(action,label,'check','secondary danger')+button('close','Annuler','','text')}</div>`)
}
function resizeDraft() {
  const field = $('#draft')
  if (!field) return
  field.style.height='auto'
  field.style.height=Math.min(136,field.scrollHeight)+'px'
}
function render(position='keep') {
  close()
  const top = $('.scroll')?.scrollTop || 0
  if (page==='home') app.innerHTML=views.home(db)
  if (page==='library') app.innerHTML=views.library(db)
  if (page==='info') app.innerHTML=views.info(item)
  if (page==='generate') app.innerHTML=heading('Générer un livre','back',control('logs','list','Journal IA','plain'))+
    `<div class="scroll">${ideaForm(idea,saved,failedBook?.message)}</div>`
  if (page==='edit'||page==='reframe') {
    const active=page==='reframe'
    app.innerHTML=heading(active?'Recadrer l’histoire':editing?'Modifier le livre':'Nouveau livre')+
      `<div class="scroll">${editForm(active?{...run.spec,pace:run.pace}:item,active)}</div>
      <footer><button class="primary" type="submit" form="edit">${icon('check')}${active?'Appliquer à cette histoire':'Enregistrer le livre'}</button></footer>`
  }
  if (page==='chat') app.innerHTML=views.chat(run,index,draft,working,error,saved,inputMode)
  if (page==='settings') app.innerHTML=views.settings(db,saved,status,fromChat,catalog)
  resizeDraft()
  const scroll=$('.scroll')
  if (scroll) scroll.scrollTop=position==='bottom'?scroll.scrollHeight:position==='top'?0:top
}
function go(next,position='top') { page=next; error=''; render(position) }
function back() {
  if (review.open) { review.close(); return true }
  if (backFromLogs()) return true
  if (sheet.open) { close(); return true }
  if (busy) { notify('Une opération est en cours.'); return true }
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
    ? 'Première étape payante. Le rendu de l’image sera soumis à ton accord séparément.'
    : 'Cet appel sera facturé si tu confirmes. Annuler empêche cet envoi uniquement.'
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

async function request(kind, op, body, accept=value=>value) {
  // Review the same object passed to the bridge. Declined calls never enter the journal.
  if (op==='chat' && reviewMode()==='all') await reviewRequest(kind,op,body)
  const trace=beginTrace(kind,op,body)
  try {
    const value=await api(op,body,operation.signal,trace.progress)
    trace.received(value)
    const result=await accept(value)
    trace.end()
    return result
  } catch (problem) {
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
  status.textContent='Chargement des modèles…'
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
        updatePicker(key,$('#'+key).value)
      }
      trace.end()
      return true
    } catch (problem) {
      trace.end(problem.message || 'unknown')
      return false
    } finally { lookups.delete(trace.entry.id) }
  }))
  button.disabled=false
  status.textContent=results.every(Boolean)?'Catalogues à jour.':
    'Actualisation impossible pour '+(!results[0]&&!results[1]?'les deux listes':!results[0]?'le texte':'les images')+'. Choix précédents conservés.'
}
async function recap() {
  activity('Le narrateur résume la scène…')
  await request('recap','chat',engine.recapRequest(run,db.models.text),
    result=>transaction(()=>engine.finishScene(run,result.text)))
}
async function send(input) {
  if (index<engine.replyIndex(run)) return
  // Save a successful checkpoint before narration so retries cannot pay for it twice.
  if (run.pending) await recap()
  const firstReply=engine.last(run).lines.length+(input?1:0)
  activity('Le narrateur écrit…')
  if (input) {
    $('.thread').insertAdjacentHTML('beforeend',`<div class="line mine"><div class="bubble"><span class="by">Moi</span><span class="speech">${e(input)}</span></div></div>`)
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
  activity('Nouvelle version en cours…')
  const body=engine.narratorRequest(alt.run,alt.input,db.models.text,alt.mode,revision)
  const turn=await request('turn','chat',body,result=>engine.readTurn(result.text,alt.run))
  engine.applyTurn(alt.run,alt.input,turn,alt.mode)
  return {candidate:alt.run,lines:turn.lines}
}
function showAlternative(result) {
  preview=result.candidate
  const scene=engine.last(run)
  const original=scene.lines.slice(scene.lastTurn.offset).filter(l=>l.role==='story')
  show(`<div class="stack"><h2>Autre version</h2>
    <details class="panel"><summary>Comparer avec la précédente</summary>
      ${original.map(l=>`<p><b>${e(l.speaker)}</b><br>${e(l.text)}</p>`).join('')}</details>
    ${result.lines.map(l=>`<p><b>${e(l.speaker)}</b><br>${e(l.text)}</p>`).join('')}
    ${button('acceptRewrite','Utiliser cette version','check')}
    ${button('close','Garder la précédente','','secondary')}</div>`)
}
function imageContext() {
  const lines=run.scenes[index].lines
  const anchor=lines.findIndex(line=>line.id===selected)
  if (anchor<0) return ''
  const passage=lines.slice(0,anchor+1).reverse()
  return `<details class="panel passage"><summary>Comparer avec le passage</summary>
    <p class="hint">Ligne sélectionnée, puis répliques précédentes. Cet extrait n’est pas ajouté au prompt.</p>
    ${passage.map(l=>`<p><b>${e(l.speaker)}</b><br>${e(l.text)}</p>`).join('')}</details>`
}

function imageEditor(source={},reason='') {
  imageSource=source
  show(`<form id="manualImage" class="inspector"><div class="stack imageFields"><h2>${source.description?'Valider le prompt':'Décrire l’image'}</h2>
    ${reason?`<p role="alert">${e(reason)}</p>`:''}
    <p class="hint">Le style enregistré et les champs ci-dessous seront envoyés à ${e(db.models.image)}.</p>
    ${imageContext()}
    ${field('description','Description visuelle',source.description,3000,4,'Sujet, geste, décor, lumière…',true)}
    ${field('imageDetails','Détails à conserver',source.details,3000,3,'Traits, vêtements, objets, positions…')}
    ${field('imageShot','Cadrage',source.shot,3000,2,'Point de vue, composition…')}
    <div id="imagePreview" class="stack"></div>
    <p class="hint">Le prompt sera conservé avec l’image sur cet appareil et inclus dans ta sauvegarde.</p></div>
    <div class="imageActions"><small id="imageCount" role="status"></small>
    <button class="primary" type="submit">${icon('image')}Valider et générer l’image</button>
    ${button('close','Annuler','','text')}</div></form>`,'imageDialog')
  updateImage()
}
function updateImage() {
  const prompt=$('#description').value.trim()
  const shot=$('#imageShot').value.trim()
  const details=$('#imageDetails').value.trim()
  const unchanged=details===(imageSource.details || '') && (details!=='' || prompt===imageSource.description)
  const identities=unchanged?imageSource.identities:[]
  const plan=prompt?compose({prompt,shot,details,identities},db.models.image,run.spec.adult,db.art):null
  const view=$('#imagePreview')
  const expanded=[...view.querySelectorAll('details')].map(d=>d.open)
  view.innerHTML=plan?.payload?inspect('image',plan.payload):''
  view.querySelectorAll('details').forEach((d,i)=>{if (i<expanded.length) d.open=expanded[i]})
  const count=$('#imageCount')
  count.classList.toggle('danger',!!plan?.overflow)
  count.textContent=plan?.overflow?`Retire ${plan.overflow} caractère${plan.overflow>1?'s':''} · ${plan.length} / ${IMAGE_LIMIT}`:
    (plan?`${plan.length} / ${IMAGE_LIMIT} · `:'')+'Une image payante · Sans appel de texte'
  $('#manualImage button[type=submit]').disabled=!plan?.payload
  return plan?.payload?plan:null
}
function viewPicture(file) {
  const picture=run.scenes[index].pictures.find(p=>p.file===file)
  if (!picture) return
  selected=picture.anchor
  show(`<img src="pictures/${file}" alt="Illustration agrandie">
    <div class="stack">
    ${saved?`<p class="hint">L’original sera conservé. ${picture.description?'Réutilise le prompt avec tes réglages actuels ou prépare une nouvelle description.':'Cette image n’a pas de prompt enregistré. Prépare un nouveau prompt à partir du passage.'}</p>
      ${picture.description?button('reuse:'+file,'Relancer avec ce prompt','retry'):''}
      ${button('illustrate','Nouveau prompt · texte payant','feather','secondary')}`:
      button('connect','Connecter OpenUncensored','key')}
    </div>`,'zoom')
}
async function prepareIllustration(current,anchor) {
  activity('Composition de la scène…')
  try {
    return await request('director','chat',engine.directorRequest(run,current,anchor,db.models.text,db.art),
      result=>engine.illustrationPlan(result.text,db.models.image,run.spec.adult,db.art,run,current))
  } catch (problem) {
    // The journal retains the original provider error. Only adjust the UI at this stage.
    if (problem.message==='length') throw new Error('directorLength')
    if (['empty','format'].includes(problem.message)) throw new Error('directorFormat')
    throw problem
  }
}
async function illustrate({payload,reference}) {
  const current=run.scenes[index]
  const anchor=selected
  if (!current.lines.some(line=>line.id===anchor)) throw new Error('anchor')
  activity('Illustration en cours…')
  const {file}=await request('image','image',payload,result=>{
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
  const person=line.role==='story' && engine.fold(line.speaker)!=='narrateur'
  show(`<div class="stack"><h2>${e(person?line.speaker:scene.title)}</h2>
    <p class="quote">${e(line.text.slice(0,400))}${line.text.length>400?'…':''}</p>
    ${person?button('profile','Fiche du personnage','edit','secondary'):''}
    ${saved && index===run.scenes.length-1 && engine.alternative(run,id)?
      button('revision','Autre version de la réponse','retry','secondary'):''}
    ${button('connect','Style visuel · '+styles[(db.art ?? defaultArt).preset][0],'settings','text')}
    <p>Le modèle de texte prépare le prompt pour ce passage. Cet appel est payant. Tu pourras modifier le prompt avant de commander l’image.</p>
    ${saved?button('illustrate','Préparer le prompt','feather')+button('describeImage','Décrire l’image moi-même','edit','text'):
      button('connect','Connecter OpenUncensored','key')}</div>`)
}
async function checkKey() {
  status={text:'Vérification en cours…'}
  render()
  try {
    const {balance}=await request('credits','credits',{},value=>{
      if (!Number.isFinite(value.balance)) throw new Error('format')
      return value
    })
    const amount=balance.toLocaleString('fr-FR',{maximumFractionDigits:4,minimumFractionDigits:2})
    status={good:balance>0,text:'Clé valide · '+amount+' $ US'+(balance<=0?' · Solde épuisé':'')}
  } catch (err) {status={text:describe(err)}}
  render()
}
async function action(command) {
  const [op,id]=command.split(':')
  if (op==='logs'||op==='liveLog') return openLogs(op==='liveLog')
  if (op==='stop') { operation?.abort(); return }
  if (op==='close') { close(); return }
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
    return show(`<div class="stack"><h2>Autre version</h2>
      <p>La dernière réponse sera réécrite en entier. Tu pourras comparer avant de la remplacer. Un appel de texte sera facturé.</p>
      ${field('revision','Indication facultative','',1500,3,'Ex. Elle me connaît bien, elle peut me contredire franchement.')}
      ${button('rewrite','Proposer une autre réponse','retry')}</div>`)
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
  if (op==='clearIdea') return confirmAction('Effacer le brouillon ?','Ton idée et les éléments récupérables seront effacés de cet appareil.','clearIdeaOK','Effacer')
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
  if (op==='run') return openRun(db.runs.find(r=>r.id===id))
  if (op==='manage') {
    const r=db.runs.find(s=>s.id===id)
    return show(`<div class="stack"><h2>${e(r.spec.title)}</h2>${button('run:'+id,'Reprendre','book')}
      ${button('erase:'+id,'Supprimer cette histoire','trash','secondary danger')}</div>`)
  }
  if (op==='remove') return confirmAction('Supprimer ce livre ?','Les histoires commencées seront conservées.','removeOK:'+id,'Supprimer')
  if (op==='erase') return confirmAction('Supprimer cette histoire ?','Toutes ses scènes et illustrations seront effacées.','eraseOK:'+id,'Supprimer')
  if (op==='dismiss') {error=''; return render()}
  if (op==='profile') {
    const name=run.scenes[index].lines.find(l=>l.id===selected).speaker
    const profile=engine.profileFor(run,name)
    const memory=run.scenes[index].memory.cast.find(c=>engine.fold(c.name)===engine.fold(name))
    return show(`<form id="profileForm" class="stack"><h2>${e(name)}</h2>
      <p class="hint">Tes indications priment sur les résumés dans cette histoire. Elles guideront les prochaines réponses et illustrations.</p>
      ${memory?'<p>'+e(memory.state)+'</p>':''}
      ${Object.entries(engine.profileFields).map(([key,label])=>field(key,label,profile[key],1800,3,'À définir…')).join('')}
      <button class="primary" type="submit">${icon('check')}Enregistrer la fiche</button></form>`)
  }
  if (op==='rhythm') return show(views.rhythmPanel(run.pace))
  if (op==='journal') return show(views.journal(run,index,saved))
  if (op==='endScene') return confirmAction('Terminer la scène ?','Un appel de texte payant résumera cet échange. Tu pourras ensuite répondre ou continuer.','recap','Résumer et terminer')
  if (op==='skipSummary') return confirmAction('Continuer sans résumé ?','Tout le dialogue restera consultable. Le narrateur reprendra avec la mémoire précédente et les quatre dernières lignes.','skipCheckpoint','Continuer sans résumé')
  if (op==='zoom' && filePattern.test(id)) return viewPicture(id)
  if (op==='clear') return confirmAction('Effacer la clé ?','Tes histoires restent sur ce téléphone.','clearOK','Effacer la clé')
  if (op==='import') return confirmAction('Restaurer la bibliothèque ?','Cette opération remplacera tes histoires, scénarios et réglages de modèles. Ta clé restera en place.','importOK','Choisir une sauvegarde')
  busy=true
  operation=new AbortController()
  let picture, bookReply, replacement, directionFailure, prepared
  error=''
  try {
    if (op==='authorKey'||op==='write'||op==='writeSimple') {
      rememberIdea()
      if (op==='authorKey') {
        saved=(await api('key')).saved
        status={}
        return render()
      }
      if (!idea.idea.trim()) return notify('Décris ton idée en quelques mots.')
      const form=$('#author')
      for (const element of form.elements) element.disabled=true
      form.setAttribute('aria-busy','true')
      form.insertAdjacentHTML('beforeend',`<div class="work monitor"><span class="spinner"></span><button type="button" data-act="liveLog"><b>Écriture · Journal IA</b><small data-live-trace>Préparation…</small></button>${control('stop','close','Annuler la demande','plain')}</div>`)
      form.querySelector('.work').scrollIntoView()
      const body=authorRequest(idea.idea,idea.adult,db.models.text,op==='writeSimple')
      const t=await request('book','chat',body,answer=>{
        bookReply=answer.text
        return generatedBook(bookReply,idea.adult,idea.pace,idea.idea)
      })
      await transaction(()=>db.templates.unshift(t))
      item=t; previous='library'; clearIdea(); go('info')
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
      notify('Livre exporté en JSON.')
    } else if (op==='importBook') {
      recovering=false
      const t=readBook((await api('bookIn')).document)
      item=t; previous='library'; editing=false; go('edit')
      notify('Vérifie le livre avant de l’enregistrer.')
    } else if (op==='start') {
      const r=engine.begin(find(id))
      await transaction(()=>db.runs.unshift(r))
      openRun(r)
      if (!r.scenes[0].lines.length && saved) await send('')
    } else if (op==='saveProfile') {
      const name=run.scenes[index].lines.find(l=>l.id===selected).speaker
      const values=Object.fromEntries(new FormData($('#profileForm')))
      await transaction(()=>engine.editProfile(run,name,values))
      notify('Fiche enregistrée pour cette histoire.')
    } else if (op==='saveTemplate') {
      const form=new FormData($('#edit'))
      const active=page==='reframe'
      const t={...(active?run.spec:item),pace:Number($('#pace').value),adult:$('#adult').checked}
      if (!active) t.title=form.get('title').trim()
      for (const key of ['genre','brief','premise','hero','cast','direction']) t[key]=form.get(key).trim()
      t.people=normalizePeople(Array.from(document.querySelectorAll('#people .person')).map(person=>{
        const values=[...person.querySelectorAll('input, textarea')].map(f=>f.value.trim())
        const [name,appearance,personality,history,voice]=values
        if (!name) {person.open=true; person.querySelector('input').focus(); throw new Error('people')}
        return {name,appearance,personality,history,voice}
      }))
      if (!t.title || !t.premise) return notify('Indique un titre et une situation de départ.')
      if (active) {
        await transaction(()=>{run.spec=t;run.pace=t.pace;run.updated=Date.now()})
        go('chat','bottom')
        return notify('Tes corrections guideront la prochaine réponse.')
      }
      await transaction(()=>{ db.templates=[t,...db.templates.filter(s=>s.id!==t.id)] })
      if (recovering) { clearIdea(); recovering=false }
      item=t; previous='library'; go('info')
    } else if (op==='removeOK') {
      await transaction(()=>{ db.templates=db.templates.filter(t=>t.id!==id) })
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
    else if (op==='saveModels'||op==='defaults') {
      const chosen=key=>$('#'+key).value || $('#'+key+'Id').value.trim()
      const pair=op==='defaults'?{...engine.models}:{text:chosen('text'),image:chosen('image')}
      if (!validModel(pair.text)||!validModel(pair.image)) return notify('Identifiant de modèle invalide.')
      await transaction(()=>{db.models=pair})
      for (const key of ['text','image']) {
        updatePicker(key,pair[key])
        $('#'+key+'Id').value=''
      }
      notify('Modèles enregistrés.')
    } else if (op==='saveArt'||op==='resetArt') {
      const art=op==='resetArt'?{...defaultArt}:{preset:$('#preset').value,details:$('#details').value.trim()}
      if (!validArt(art)) {
        $('#details').focus()
        return notify('Décris ton style libre avant de l’enregistrer.')
      }
      await transaction(()=>{db.art=art})
      $('#preset').value=art.preset
      $('#details').value=art.details
      notify('Style enregistré pour les prochaines illustrations.')
    } else if (op==='pace'||op==='pin') {
      await transaction(()=>{
        if (op==='pace') run.pace=Number($('#pace').value)
        else run.notes=$('#notes').value.trim()
      })
      render(); notify(op==='pace'?'Rythme mis à jour.':'Faits enregistrés.')
    } else if (op==='scene') {
      index=Number(id); render('top')
    } else if (op==='continue'||op==='send') await send(op==='send'?draft.trim():'')
    else if (op==='recap') await recap()
    else if (op==='skipCheckpoint') await transaction(()=>engine.skipCheckpoint(run))
    else if (op==='illustrate') prepared=await prepareIllustration(run.scenes[index],selected)
    else if (op==='manualImage') picture=await illustrate(plan)
    else if (op==='export') {
      await api('export',{library:db})
      notify('Bibliothèque exportée, sans la clé API.')
    } else if (op==='importOK') {
      close()
      const before=db.runs.flatMap(r=>r.scenes.flatMap(s=>s.pictures))
      const next=validate((await api('import')).library)
      await transaction(()=>{db=next})
      for (const p of before) await api('unlink',{file:p.file})
      fromChat=false; go('home'); notify('Bibliothèque restaurée.')
    }
  } catch (problem) {
    const message=['declined','cancel'].includes(problem.message)?'':describe(problem)
    if (page==='generate' && (op==='write'||op==='writeSimple') && message) {
      const reason=({book:'Le modèle n’a pas fourni un livre complet.',people:'Les fiches de personnages sont incomplètes ou en double.',
        length:'La réponse a atteint la limite de génération du modèle.'})[problem.message] || message
      failedBook={message:reason,raw:bookReply}
    } else if (op==='illustrate' && ['directorLength','directorFormat'].includes(problem.message) && !$('#logs').open) {
      directionFailure=message
    } else if (page==='chat') error=message
    else if (message) notify(message)
  } finally {
    busy=false; operation=null; working=''
    if (page==='generate' && $('#author').hasAttribute('aria-busy')) {
      render()
      if (failedBook) $('#authorError').scrollIntoView({block:'center'})
    }
    if (page==='chat') {
      render()
      if (replacement) showAlternative(replacement)
      if (directionFailure) imageEditor({},directionFailure)
      if (prepared) imageEditor(prepared.reference)
      if (plan && !picture) imageEditor(plan.reference,error || 'Envoi interrompu. Vérifie le journal IA avant de réessayer.')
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
    catch { target.value=reviewMode(); notify(errors.storage) }
    return
  }
  if (target.matches('#sheet .inspector select')) return refreshExample()
  if (!target.matches('[data-model]')) return
  const custom=$('#'+target.id+'Id')
  custom.closest('div').hidden=!!target.value
  if (!target.value) custom.focus()
})
document.addEventListener('submit', event=>{
  event.preventDefault()
  const op={author:'write',manualImage:'manualImage',profileForm:'saveProfile',edit:'saveTemplate',composer:'send',models:'saveModels',art:'saveArt'}[event.target.id]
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
    target.closest('.person').querySelector('summary').textContent=target.value||'Nouveau personnage'
  if (target.id==='draft') {
    draft=target.value
    const send=$('.sendButton')
    send.innerHTML=draft.trim()?icon('send'):'Continuer '+icon('next')
    send.setAttribute('aria-label',draft.trim()?'Envoyer':'Continuer')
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
    restoreIdea()
    render()
    const access=await api('status')
    saved=access.saved
    if (page==='settings'||page==='chat') render()
  } catch (problem) {
    if (db) notify(describe(problem))
    else app.textContent=describe(problem)
  }
}
init()
