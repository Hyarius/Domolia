import { t } from './i18n.js'

// Only compact, allowlisted diagnostics survive a WebView restart. Bodies are session-only.
export const kinds = {}
for (const key of ['textModels','imageModels','credits','book','refine','turn','recap','director','layout','verify','image'])
  Object.defineProperty(kinds, key, { enumerable: true, get: () => t(`kind.${key}`) })
export const phases = {}
for (const key of ['queue','connect','upload','waiting','headers','receiving','decode','validate','success','error','cancel','interrupted'])
  Object.defineProperty(phases, key, { enumerable: true, get: () => t(`phase.${key}`) })
const routes = {
  textModels:'/models?available=true', imageModels:'/images/models', credits:'/credits',
  chat:'/chat/completions', image:'/images/generations',
  novelaiImage:{base:'https://image.novelai.net', path:'/ai/generate-image'}
}
export function endpoint(op) {
  if (!Object.hasOwn(routes,op)) throw new Error('trace')
  const route=typeof routes[op]==='string'?{path:'/v1'+routes[op]}:routes[op]
  return {method:op==='chat'||op==='image'||op==='novelaiImage'?'POST':'GET',
    base:route.base || 'https://api.openuncensored.com', path:route.path}
}
const STORE='domolia.trace.v1'
const LIMIT=50
const MAX_TEXT=65536
const budget=1000000
const concealed=()=>t('logs.masked')

export function scrub(value) {
  return String(value)
    .replace(/data:image\/[\w.+-]+;base64,[a-z0-9+/=]+/gi,()=>t('logs.imageOmitted'))
    .replace(/\b(?:ou|sk|pst)-[\w.-]{5,}/gi,()=>concealed())
    .replace(/\bBearer\s+[^\s"',}]+/gi,()=>concealed())
    .replace(/((?:authorization|api[_-]?key|access[_-]?token|password|secret|cookie)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,(_,prefix)=>prefix+concealed())
}
function bodyText(data) {
  const clean = typeof data==='string'?scrub(data):scrub(JSON.stringify(data,(key,value)=>
    /^(authorization|api[_-]?key|access[_-]?token|token|password|secret|cookie|b64_json|reasoning(_content)?)$/i.test(key) ?
      concealed() : value,2))
  return clean.length>MAX_TEXT?clean.slice(0,MAX_TEXT)+t('logs.truncated'):clean
}
const compact = value => scrub(value).slice(0,190)
const metadata = ({request,response,problem,...fields}) => fields
const duration = (entry,now) => Math.max(0, Math.round(now-entry.start))
const stages = new Set(['connect','upload','waiting','headers','receiving','decode'])
const headerNames=['X-Request-ID','X-OU-Model','X-OU-Provider','X-OU-Latency-Ms','X-OU-Attempts','Retry-After','Content-Type']
export function createLog(storage, onChange=()=>{}, now=()=>Date.now()) {
  let records=[]
  try {
    const saved=JSON.parse(storage?.getItem(STORE)||'[]')
    if (Array.isArray(saved)) records=saved.slice(0,LIMIT).map(metadata).map(entry=>{
      if (entry.state==='active') entry.state='interrupted'
      return entry
    })
  } catch { records=[] }
  function persist() {
    try { storage?.setItem(STORE,JSON.stringify(records.map(metadata))) }
    catch { /* Full storage must never block generation. */ }
  }
  function changed(save=true) {
    if (save) persist()
    try { onChange() } catch { /* Keep transport independent of the UI. */ }
  }
  function trim() {
    let used=0
    for (const row of records) {
      used+=(row.request?.length||0)+(row.response?.length||0)+(row.problem?.length||0)
      if (used>budget) {
        delete row.request
        delete row.response
        delete row.problem
      }
    }
  }
  function begin(kind, op, body) {
    if (!Object.hasOwn(kinds,kind) || !Object.hasOwn(routes,op)) throw new Error('trace')
    const entry={id:crypto.randomUUID(), kind, start:now(), state:'active', stage:'queue',
      ...endpoint(op), model:compact(body.model||''),
      stream:body.stream===true, elapsed:0, events:[{stage:'queue',ms:0}], headers:{},
      request:op==='credits'?t('inspect.noContent'):bodyText(body)}
    records.unshift(entry)
    let savedAt=0, decoded=false
    records.length=Math.min(records.length,LIMIT)
    trim()
    changed()
    function step(stage) {
      entry.elapsed=duration(entry,now())
      if (entry.stage===stage) return false
      entry.stage=stage
      if (entry.events.length<18) entry.events.push({stage,ms:entry.elapsed})
      return true
    }
    function progress(event) {
      if (entry.state!=='active' || !stages.has(event.stage)) return
      const moved=step(event.stage)
      for (const name of ['bytes','frames','sentBytes','status','chars','nativeMs']) {
        if (Number.isFinite(event[name])) entry[name]=event[name]
      }
      if (event.stage==='headers' && entry.headersMs===undefined) entry.headersMs=entry.elapsed
      if (event.bytes>0 && entry.firstBytesMs===undefined) entry.firstBytesMs=entry.elapsed
      for (const name of headerNames) if (event[name]) entry.headers[name]=compact(event[name])
      if (event.usage) {
        entry.usage={}
        for (const key of ['prompt_tokens','completion_tokens','total_tokens','cost']) {
          if (Number.isFinite(event.usage[key])) entry.usage[key]=event.usage[key]
        }
      }
      if (event.finish_reason) entry.finish=compact(event.finish_reason)
      if (event.id) entry.responseId=compact(event.id)
      if (event.model) entry.actualModel=compact(event.model)
      if (event.message) entry.problem=bodyText([event.type,event.code,event.message].filter(Boolean).join(' · '))
      const firstText=event.text && entry.firstTextMs===undefined
      if (event.text) {
        if (event.stage==='decode') decoded=true
        if (firstText) entry.firstTextMs=entry.elapsed
        entry.response=bodyText(event.text)
        entry.chars=event.chars || event.text.length
      }
      const save=!!(moved || firstText || entry.elapsed-savedAt>=5000)
      if (save) savedAt=entry.elapsed
      changed(save)
    }
    function received(value) {
      if (entry.state!=='active') return
      if (op==='textModels'||op==='imageModels') entry.response=bodyText(value.ids)
      else if (op==='image') entry.response=t('logs.imageReceived')
      else if (op==='credits') entry.response=bodyText({remaining_usd:value.balance})
      else if (typeof value.text==='string') {
        // The native decoder has access to the actual secret for exact-match masking.
        if (!decoded) entry.response=bodyText(value.text)
        entry.chars=value.text.length
        if (entry.firstTextMs===undefined) entry.firstTextMs=duration(entry,now())
      }
      step('validate')
      changed()
    }
    function end(code) {
      if (entry.state!=='active') return
      entry.elapsed=duration(entry,now())
      entry.state=!code?'success':code==='cancel'?'cancel':'error'
      if (code) entry.error=/^[a-zA-Z0-9_-]{1,36}$/.test(code)?compact(code):'unknown'
      entry.events.push({stage:entry.state,ms:entry.elapsed})
      trim()
      changed()
    }
    return {entry,progress,received,end}
  }
  return {
    begin,
    get records() {return records},
    clear() {
      records=records.filter(r=>r.state==='active')
      changed()
    },
    export(includeText=false, id=null) {
      const rows=records.filter(r=>!id||id===r.id)
      return {format:'domolia.ai-traces',version:1,created:new Date(now()).toISOString(),includesText:includeText,
        records:structuredClone(rows.map(r=>({...(includeText ? r : metadata(r)),
          elapsed:r.state==='active'?duration(r,now()):r.elapsed})))}
    }
  }
}
