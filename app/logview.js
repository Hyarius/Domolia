import { e, icon } from './parts.js'
import { createLog, phases, kinds } from './traces.js'

const panel=document.querySelector('#logs')
let selected=null, mode='list', timer=null, filter='all', scroll=0, exporting=false
const running=r=>r?.state==='active'
const seconds=ms=>ms<1000?ms+' ms':(ms/1000).toFixed(1).replace('.',',')+' s'
const elapsed=r=>running(r)?Math.max(0,Date.now()-r.start):r.elapsed
const size=n=>n<1024?n+' o':(n/1024).toFixed(1).replace('.',',')+' Ko'
const time=r=>new Date(r.start).toLocaleString('fr-FR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})
const amount=r=>r.chars?r.chars.toLocaleString('fr-FR')+' car.':r.bytes?size(r.bytes):''
const summary=r=>[phases[running(r)?r.stage:r.state],seconds(elapsed(r)),amount(r)].filter(Boolean).join(' · ')
const link=(op,label,cls='text')=>`<button type="button" class="${cls}" data-log="${op}">${label}</button>`
const steps={cancel:'Appel interrompu',dns:'Nom du serveur introuvable',connect:'Connexion refusée',network:'Connexion interrompue',
  tls:'Erreur de connexion sécurisée',timeout:'Délai réseau dépassé',book:'Format du livre invalide',
  people:'Fiches des personnages invalides',format:'Réponse illisible',length:'Limite de texte atteinte',
  upstream:'Erreur signalée par le fournisseur',incomplete:'Flux interrompu avant sa fin',http401:'Clé refusée',
  http402:'Crédits insuffisants',http429:'Trop de requêtes',storage:'Échec du stockage local'}
const label=r=>r.kind==='director' && r.error==='length'
  ? 'Description interrompue avant l’appel au modèle d’image'
  : steps[r.error]||r.error
function tick() {
  const active=logger.records.find(running)
  for(const node of document.querySelectorAll('[data-live-trace]')) {
    if (active) node.textContent=summary(active)
  }
  if (panel.open) {
    for(const node of panel.querySelectorAll('[data-duration]')) {
      const row=logger.records.find(r=>r.id===node.dataset.duration)
      if(row) node.textContent=seconds(elapsed(row))
    }
  }
  if (!active && timer) {clearInterval(timer);timer=null}
}
function change() {
  if (!timer && logger.records.some(running)) timer=setInterval(tick,500)
  if (panel.open && (mode==='list'||mode==='detail')) draw(true)
  tick()
}
let cache
try {cache=localStorage} catch { /* Restricted storage: keep an in-memory journal. */ }
const logger=createLog(cache,change)
export const beginTrace=logger.begin
export function openLogs(live=false) {
  selected=live?logger.records[0]?.id:null
  mode=selected?'detail':'list'
  filter='all'
  scroll=0
  draw()
  panel.showModal()
}
export function backFromLogs() {
  if (!panel.open) return false
  if (mode==='list') panel.close()
  else if (mode==='detail') {mode='list';selected=null;draw();panel.querySelector('.logbody').scrollTop=scroll}
  else {mode=selected?'detail':'list';draw()}
  return true
}

function row(r) {
  const status=phases[running(r)?r.stage:r.state]
  return link('show:'+r.id,`<div><div class="row"><b>${e(kinds[r.kind])}</b><span data-duration="${r.id}">${seconds(elapsed(r))}</span></div>
    <div class="traceStatus ${r.state}">${e(status)}${r.status?' · HTTP '+r.status:''}${r.error?' · '+e(label(r)):''}</div>
    <small>${e([time(r),r.model,amount(r)].filter(Boolean).join(' · '))}</small></div>${icon('right')}`,'logrow')
}
function list() {
  const rows=logger.records.filter(r=>filter==='all'||(filter==='error'?['error','interrupted','cancel'].includes(r.state):running(r)))
  return `<div class="logtabs">${[['all','Tous'],['active','En cours'],['error','Incidents']].map(([key,title])=>
    link('filter:'+key,title,filter===key?'on':'')).join('')}</div>
    <p class="hint">Les 50 derniers appels restent sur cet appareil. Les textes s’effacent à la fermeture de l’application.</p>
    ${rows.length?rows.map(row).join(''):'<p class="emptylog">Aucun appel à afficher.</p>'}`
}
function pair(key,value) {
  return value===undefined||value===null||value===''?'':`<div><dt>${e(key)}</dt><dd>${e(value)}</dd></div>`
}
function detail(r) {
  const h=r.headers,usage=r.usage||{}
  const times=[['En-têtes HTTP',r.headersMs],['Premiers octets',r.firstBytesMs],['Premier texte',r.firstTextMs]]
  return `<div class="logsummary"><div class="row"><b>${e(kinds[r.kind])}</b>
      <strong data-duration="${r.id}">${seconds(elapsed(r))}</strong></div>
    <div class="traceStatus ${r.state}">${e(phases[running(r)?r.stage:r.state])}${r.status?' · HTTP '+r.status:''}${amount(r)?' · '+amount(r):''}</div>
    <small>${time(r)} · ${e(r.model||'OpenUncensored')}</small></div>
    ${r.error?`<div class="traceError">${e(label(r))} · ${e(phases[r.stage])}</div>`:''}
    ${r.problem?`<pre class="traceError">${e(r.problem)}</pre>`:''}
    <p class="logroute">${r.method} ${r.path}${r.stream?' · flux':''}</p>
    <dl class="stats">
      ${times.map(([name,t])=>t===undefined?'':pair(name,seconds(t))).join('')}
      ${pair('Envoi',r.sentBytes===undefined?null:size(r.sentBytes))}
      ${pair('Réception',r.bytes===undefined?null:size(r.bytes))}
      ${pair('Fragments',r.frames||null)}
      ${pair('Modèle utilisé',h['X-OU-Model']||r.actualModel)}
      ${pair('Fournisseur',h['X-OU-Provider'])}
      ${pair('Latence annoncée',h['X-OU-Latency-Ms']?h['X-OU-Latency-Ms']+' ms':null)}
      ${pair('Tentatives',h['X-OU-Attempts'])}
      ${pair('Jetons en entrée',usage.prompt_tokens)}${pair('Jetons en sortie',usage.completion_tokens)}
      ${pair('Jetons au total',usage.total_tokens)}
      ${pair('Coût',usage.cost===undefined?null:usage.cost+' $ US')}
      ${pair('Fin',r.finish)}${pair('Réessayer après',h['Retry-After'])}
      ${pair('ID de requête',h['X-Request-ID']||r.responseId)}
    </dl>
    <details data-section="timeline"><summary>Chronologie</summary><dl class="stats">
    ${r.events.map(ev=>pair(phases[ev.stage],seconds(ev.ms))).join('')}</dl></details>
    <details data-section="out"><summary>Requête envoyée</summary><pre>${e(r.request||'Contenu non conservé.')}</pre></details>
    <details data-section="in" open><summary>Réponse reçue</summary><pre>${e(r.response||r.problem||(running(r)?'En attente des premiers caractères…':'Aucun texte conservé.'))}</pre></details>`
}
function prompt() {
  if (mode==='clear') return `<div class="stack"><p>Les traces terminées seront supprimées de cet appareil. Une demande en cours restera visible.</p>
    ${link('erase','Effacer les traces','secondary danger')}${link('back','Annuler')}</div>`
  return `<div class="stack"><p>${selected?'Cet appel':'Tous les appels'} · fichier JSON</p>
    ${link('safe','Exporter le diagnostic','primary')}
    <p class="hint">Durées, modèles, identifiants techniques, codes d’erreur et volumes, sans les textes ni le solde.</p>
    <label class="toggle"><input id="includeText" type="checkbox"><span>Inclure les contenus privés<small>Les consignes, récits, personnages, soldes et messages d’erreur de cette session peuvent apparaître en clair. Vérifie le fichier avant de le partager.</small></span></label>
    <button class="secondary" data-log="full" disabled>Exporter avec les textes</button>
    <p role="status" id="exportStatus"></p></div>`
}
function draw(keep=false) {
  const main=panel.querySelector('.logbody')
  const top=keep?main?.scrollTop||0:0
  const states=new Map([...panel.querySelectorAll('[data-section]')].map(el=>[el.dataset.section,el.open]))
  const current=logger.records.find(r=>r.id===selected)
  if (mode==='detail'&&!current) {mode='list';selected=null}
  const title={list:'Journal IA',detail:'Détail de l’appel',export:'Exporter le journal',clear:'Effacer le journal'}[mode]
  const actions=(mode==='list'||mode==='detail') && logger.records.length
  panel.innerHTML=`<header>${mode==='list'?'':link('back',icon('back')+'<span class="sr">Retour au journal</span>','plain')}
    <h2>${title}</h2>${link('close',icon('close')+'<span class="sr">Fermer le journal</span>','plain')}</header>
    <div class="logbody">${mode==='list'?list():mode==='detail'?detail(current):prompt()}</div>
    ${actions?`<footer>${link('export',icon('download')+(selected?'Exporter cet appel':'Exporter'),'text')}
    ${mode==='list'?link('clear','Effacer','text danger'):''}
    ${running(current)?link('cancel','Annuler l’appel','text danger'):''}</footer>`:''}`
  if(keep) for (const el of panel.querySelectorAll('[data-section]')) {
    if(states.has(el.dataset.section)) el.open=states.get(el.dataset.section)
  }
  panel.querySelector('.logbody').scrollTop=top
}
panel.addEventListener('change',ev=>{
  if(ev.target.id==='includeText') panel.querySelector('[data-log=full]').disabled=!ev.target.checked
})
panel.addEventListener('cancel',ev=>{ev.preventDefault();backFromLogs()})
panel.addEventListener('click',async ev=>{
  const btn=ev.target.closest('[data-log]')
  if (!btn) return
  const [op,id]=btn.dataset.log.split(':')
  if (op==='close') return panel.close()
  if (op==='back') return backFromLogs()
  if (op==='cancel') return window.dispatchEvent(new CustomEvent('cancel-ai',{detail:selected}))
  if (op==='filter') filter=id
  if (op==='show') {scroll=panel.querySelector('.logbody').scrollTop;selected=id;mode='detail'}
  if (op==='clear'||op==='export') mode=op
  if (op==='erase') {logger.clear();mode='list'}
  if (op==='safe'||op==='full') {
    if(exporting || (op==='full'&&!panel.querySelector('#includeText')?.checked)) return
    const status=panel.querySelector('#exportStatus')
    try {
      exporting=true
      status.textContent='Enregistrement…'
      await window.nativeCall('traceOut',{document:logger.export(op==='full',selected)})
      status.textContent='Journal enregistré.'
    } catch (error) {
      status.textContent=error.message==='cancel'?'Export annulé.':'Échec de l’enregistrement.'
    } finally {exporting=false}
    return
  }
  draw()
})
