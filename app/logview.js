import { e, icon } from './parts.js'
import { createLog, phases, kinds } from './traces.js'
import { t, locale, getLanguage } from './i18n.js'

const panel=document.querySelector('#logs')
let selected=null, mode='list', timer=null, filter='all', scroll=0, exporting=false
const running=r=>r?.state==='active'
const separator=()=>getLanguage()==='fr'?',':'.'
const seconds=ms=>ms<1000?ms+' ms':(ms/1000).toFixed(1).replace('.',separator())+' s'
const elapsed=r=>running(r)?Math.max(0,Date.now()-r.start):r.elapsed
const size=n=>n<1024?t('units.bytes',{n}):t('units.kilobytes',{n:(n/1024).toFixed(1).replace('.',separator())})
const time=r=>new Date(r.start).toLocaleString(locale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})
const amount=r=>r.chars?t('units.chars',{n:r.chars.toLocaleString(locale())}):r.bytes?size(r.bytes):''
const summary=r=>[phases[running(r)?r.stage:r.state],seconds(elapsed(r)),amount(r)].filter(Boolean).join(' · ')
const link=(op,label,cls='text')=>`<button type="button" class="${cls}" data-log="${op}">${label}</button>`
const stepKeys=['cancel','dns','connect','network','tls','timeout','book','modelJson','people','format','length','upstream','incomplete',
  'http401','http402','http429','storage']
const label=r=>r.kind==='director' && r.error==='length'
  ? t('step.directorStopped')
  : stepKeys.includes(r.error)?t('step.'+r.error):r.error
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
  return `<div class="logtabs">${[['all','logs.all'],['active','logs.active'],['error','logs.incidents']].map(([key,title])=>
    link('filter:'+key,e(t(title)),filter===key?'on':'')).join('')}</div>
    <p class="hint">${e(t('logs.hint'))}</p>
    ${rows.length?rows.map(row).join(''):`<p class="emptylog">${e(t('logs.empty'))}</p>`}`
}
function pair(key,value) {
  return value===undefined||value===null||value===''?'':`<div><dt>${e(key)}</dt><dd>${e(value)}</dd></div>`
}
function detail(r) {
  const h=r.headers,usage=r.usage||{}
  const times=[[t('logs.headersMs'),r.headersMs],[t('logs.firstBytesMs'),r.firstBytesMs],[t('logs.firstTextMs'),r.firstTextMs]]
  return `<div class="logsummary"><div class="row"><b>${e(kinds[r.kind])}</b>
      <strong data-duration="${r.id}">${seconds(elapsed(r))}</strong></div>
    <div class="traceStatus ${r.state}">${e(phases[running(r)?r.stage:r.state])}${r.status?' · HTTP '+r.status:''}${amount(r)?' · '+amount(r):''}</div>
    <small>${time(r)} · ${e(r.model||'OpenUncensored')}</small></div>
    ${r.error?`<div class="traceError">${e(label(r))} · ${e(phases[r.stage])}</div>`:''}
    ${r.problem?`<pre class="traceError">${e(r.problem)}</pre>`:''}
    <p class="logroute">${r.method} ${r.path}${r.stream?' · '+e(t('logs.stream')):''}</p>
    <dl class="stats">
      ${times.map(([name,ms])=>ms===undefined?'':pair(name,seconds(ms))).join('')}
      ${pair(t('logs.sent'),r.sentBytes===undefined?null:size(r.sentBytes))}
      ${pair(t('logs.received'),r.bytes===undefined?null:size(r.bytes))}
      ${pair(t('logs.frames'),r.frames||null)}
      ${pair(t('logs.usedModel'),h['X-OU-Model']||r.actualModel)}
      ${pair(t('logs.provider'),h['X-OU-Provider'])}
      ${pair(t('logs.latency'),h['X-OU-Latency-Ms']?h['X-OU-Latency-Ms']+' ms':null)}
      ${pair(t('logs.attempts'),h['X-OU-Attempts'])}
      ${pair(t('logs.tokensIn'),usage.prompt_tokens)}${pair(t('logs.tokensOut'),usage.completion_tokens)}
      ${pair(t('logs.tokensTotal'),usage.total_tokens)}
      ${pair(t('logs.cost'),usage.cost===undefined?null:usage.cost+' $ US')}
      ${pair(t('logs.finish'),r.finish)}${pair(t('logs.retryAfter'),h['Retry-After'])}
      ${pair(t('logs.requestId'),h['X-Request-ID']||r.responseId)}
    </dl>
    <details data-section="timeline"><summary>${e(t('logs.timeline'))}</summary><dl class="stats">
    ${r.events.map(ev=>pair(phases[ev.stage],seconds(ev.ms))).join('')}</dl></details>
    <details data-section="out"><summary>${e(t('logs.requestSent'))}</summary><pre>${e(r.request||t('logs.noContentKept'))}</pre></details>
    <details data-section="in" open><summary>${e(t('logs.responseReceived'))}</summary><pre>${e(r.response||r.problem||(running(r)?t('logs.waitingText'):t('logs.noTextKept')))}</pre></details>`
}
function prompt() {
  if (mode==='clear') return `<div class="stack"><p>${e(t('logs.clearPrompt'))}</p>
    ${link('erase',e(t('logs.eraseTraces')),'secondary danger')}${link('back',e(t('common.cancel')))}</div>`
  return `<div class="stack"><p>${e(selected?t('logs.thisCall'):t('logs.allCalls'))} · ${e(t('logs.fileJson'))}</p>
    ${link('safe',e(t('logs.exportDiagnostic')),'primary')}
    <p class="hint">${e(t('logs.safeHint'))}</p>
    <label class="toggle"><input id="includeText" type="checkbox"><span>${e(t('logs.includePrivate'))}<small>${e(t('logs.includePrivateHint'))}</small></span></label>
    <button class="secondary" data-log="full" disabled>${e(t('logs.exportFull'))}</button>
    <p role="status" id="exportStatus"></p></div>`
}
function draw(keep=false) {
  const main=panel.querySelector('.logbody')
  const top=keep?main?.scrollTop||0:0
  const states=new Map([...panel.querySelectorAll('[data-section]')].map(el=>[el.dataset.section,el.open]))
  const current=logger.records.find(r=>r.id===selected)
  if (mode==='detail'&&!current) {mode='list';selected=null}
  const titles={list:t('logs.title'),detail:t('logs.detailTitle'),export:t('logs.exportTitle'),clear:t('logs.clearTitle')}
  const actions=(mode==='list'||mode==='detail') && logger.records.length
  panel.setAttribute('aria-label',t('logs.title'))
  panel.innerHTML=`<header>${mode==='list'?'':link('back',icon('back')+`<span class="sr">${e(t('logs.backAria'))}</span>`,'plain')}
    <h2>${e(titles[mode])}</h2>${link('close',icon('close')+`<span class="sr">${e(t('logs.closeAria'))}</span>`,'plain')}</header>
    <div class="logbody">${mode==='list'?list():mode==='detail'?detail(current):prompt()}</div>
    ${actions?`<footer>${link('export',icon('download')+e(selected?t('logs.exportThisCall'):t('logs.export')),'text')}
    ${mode==='list'?link('clear',e(t('logs.erase')),'text danger'):''}
    ${running(current)?link('cancel',e(t('logs.cancelCall')),'text danger'):''}</footer>`:''}`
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
      status.textContent=t('logs.saving')
      await window.nativeCall('traceOut',{document:logger.export(op==='full',selected)})
      status.textContent=t('logs.saved')
    } catch (error) {
      status.textContent=error.message==='cancel'?t('logs.exportCancelled'):t('logs.saveFailed')
    } finally {exporting=false}
    return
  }
  draw()
})
