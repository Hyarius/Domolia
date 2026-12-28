import { compose } from './art.js'
import { authorRequest, refineRequest } from './books.js'
import { e } from './parts.js'
import { begin, scene, rhythms, inputModes, narratorRequest, directorRequest, layoutRequest, verifyRequest, recapRequest } from './story.js'
import { endpoint } from './traces.js'
import { t } from './i18n.js'

const templateKeys = ['book','refine','simple','opening','turn','continue','follow','rewrite','next','resume','recap',
  'checkpoint','director','layout','verify','image','novelai','manual','credits','textModels','imageModels']
export const templates = {}
for (const key of templateKeys)
  Object.defineProperty(templates, key, { enumerable: true, get: () => t(`template.${key}`) })

// Only the variable inputs are synthetic. The prompts and envelopes come from production builders.
export function example(kind, {models,art,novelai}, adult=false, pace=2, mode='auto') {
  const chat=body=>({op:'chat',body})
  if (['credits','textModels','imageModels'].includes(kind)) return {op:kind}
  const bookModel=models.book ?? models.text
  if (kind==='book'||kind==='simple') return chat(authorRequest(t('placeholder.idea'),adult,bookModel,kind==='simple'))
  if (kind==='refine') {
    const person={name:t('placeholder.name'),appearance:t('placeholder.appearance'),personality:t('placeholder.personality'),
      history:t('placeholder.history'),voice:t('placeholder.voice')}
    const book={title:t('placeholder.title'),genre:t('placeholder.genre'),brief:t('placeholder.brief'),
      premise:t('placeholder.premise'),hero:t('placeholder.hero'),cast:t('placeholder.cast'),
      direction:t('placeholder.direction'),pace,adult,people:[person]}
    return chat(refineRequest(book,t('placeholder.bookChange'),bookModel))
  }
  if (kind==='image'||kind==='manual') {
    const data={shot:t('placeholder.shot'),prompt:kind==='image'?t('placeholder.generatedDescription'):t('placeholder.myDescription'),
      details:kind==='image'?t('placeholder.visibleDetails'):t('placeholder.optionalDetails')}
    return {op:'image',body:compose(data,models.image,adult,art).payload}
  }
  if (kind==='novelai') {
    const data={shot:t('placeholder.shot'),prompt:t('placeholder.generatedDescription'),details:t('placeholder.visibleDetails')}
    return {op:'novelaiImage',body:compose(data,models.novelai ?? 'nai-diffusion-5-full',adult,art,
      {provider:'novelai',negative:novelai?.negative || ''}).payload}
  }
  const person={name:t('placeholder.name'),appearance:t('placeholder.appearance'),personality:t('placeholder.personality'),
    history:t('placeholder.history'),voice:t('placeholder.voice')}
  const run=begin({title:t('placeholder.title'),genre:t('placeholder.genre'),premise:t('placeholder.premise'),brief:t('placeholder.brief'),
    hero:t('placeholder.hero'),cast:t('placeholder.cast'),direction:t('placeholder.direction'),people:[person],adult,pace})
  if (kind==='opening') return chat(narratorRequest(run,'',models.text))
  run.profiles=[{...person,appearance:t('placeholder.correctedAppearance')}]
  run.notes=t('placeholder.pinnedFacts')
  const current=run.scenes[0]
  current.title=t('placeholder.scene')
  current.memory={summary:t('placeholder.summary'),cast:[{name:person.name,appearance:t('placeholder.traits'),state:t('placeholder.state')}],threads:[t('placeholder.thread')]}
  current.progress={continues:kind==='follow'?1:0,changes:[t('placeholder.change')]}
  current.lines=[
    {id:'1',role:'story',speaker:'Narrateur',text:t('placeholder.narration')},
    {id:'2',role:'player',text:t('placeholder.previousAction'),mode},
    {id:'3',role:'story',speaker:person.name,text:t('placeholder.line')}
  ]
  if (kind==='director'||kind==='layout'||kind==='verify') {
    const direction={shot:t('placeholder.shot'),prompt:t('placeholder.generatedDescription'),
      continuity:t('placeholder.visibleDetails'),identities:[{name:person.name,look:t('placeholder.traits')}]}
    const layout={camera:t('placeholder.camera'),focus:t('placeholder.layoutFocus'),
      placements:[{subject:t('placeholder.subject'),position:t('placeholder.position'),
        pose:t('placeholder.pose'),facing:t('placeholder.facing')}]}
    if (kind==='layout') return chat(layoutRequest(run,current,'3',direction,models.text))
    if (kind==='verify') return chat(verifyRequest(run,current,'3',direction,layout,models.text,art))
    current.pictures=[{anchor:'1',shot:t('placeholder.previousShot'),identities:[{name:person.name,look:t('placeholder.illustratedTraits')}]}]
    return chat(directorRequest(run,current,'3',models.text,art))
  }
  if (kind==='recap'||kind==='checkpoint') {
    run.pending=kind==='checkpoint'
    current.next=kind==='checkpoint'?current.title:t('placeholder.nextScene')
    current.checkpoint=kind==='checkpoint'
    return chat(recapRequest(run,models.text))
  }
  if (kind==='next'||kind==='resume') {
    current.checkpoint=kind==='resume'
    run.scenes.push(scene(current.checkpoint?current.title:t('placeholder.nextScene'),current.memory))
  }
  const revision=kind==='rewrite'?{discarded:t('placeholder.discarded'),direction:t('placeholder.indication')}:null
  return chat(narratorRequest(run,kind==='turn'||revision?t('placeholder.intervention'):'',models.text,mode,revision))
}

const select=(id,label,options,value)=>`<label class="field"><span>${e(label)}</span><select id="${id}">
  ${Object.entries(options).map(([key,title])=>`<option value="${key}" ${key===value?'selected':''}>${e(title)}</option>`).join('')}
</select></label>`

export function templatePanel(review) {
  return `<div class="stack inspector"><h2>${e(t('requests.title'))}</h2>
    ${select('reviewMode',t('requests.reviewBefore'),{image:t('requests.reviewImage'),all:t('requests.reviewAll')},review)}
    <p class="hint">${e(t('requests.reviewHint'))}</p>
    <h3>${e(t('requests.templatesTitle'))}</h3>
    <p class="hint">${e(t('requests.templatesHint'))}</p>
    ${select('requestKind',t('requests.operation'),templates,'book')}
    <div class="row" id="variants">
      ${select('requestAudience',t('requests.audience'),{general:t('requests.audienceGeneral'),adult:t('requests.audienceAdult')},'general')}
      ${select('requestPace',t('requests.pace'),Object.fromEntries(rhythms.map((r,i)=>[String(i),r[0]])),'2')}
    </div>
    <div id="requestModeField">${select('requestMode',t('requests.mode'),inputModes,'auto')}</div>
    <div id="requestExample" class="stack"></div></div>`
}

function section(title,value,open=false,cls='') {
  return `<details class="panel ${cls}" ${open?'open':''}><summary>${e(title)}</summary><pre>${e(value)}</pre></details>`
}

export function inspect(op,body) {
  const {method,path}=endpoint(op)
  const headers={Authorization:t('inspect.masked'),Accept:body?.stream?'text/event-stream, application/json':'application/json'}
  if (body) headers['Content-Type']='application/json; charset=utf-8'
  const {base}=endpoint(op)
  const route=`<div class="destination"><strong>${e(body?.model || 'OpenUncensored')}</strong><small>${e(base)}<br>${method} ${e(path)}</small></div>`
  const transport=section(t('inspect.headers'),JSON.stringify(headers,null,2))
  if (!body) return route+`<p>${e(t('inspect.noBody'))}</p>`+transport
  const {messages,prompt,...params}=body
  const roles={system:t('inspect.roleSystem'),user:t('inspect.roleUser'),assistant:t('inspect.roleAssistant')}
  const content=messages?messages.map(({role,content},i)=>{
    let view=content
    if (role!=='system' && content.startsWith('{')) {
      try {view=JSON.stringify(JSON.parse(content),null,2)} catch { /* Free-form brief. */ }
    }
    return section(`${i+1} · ${roles[role]} (${role})`,view,i===0)
  }).join(''):section(t('inspect.finalDescription'),prompt,true)
  return route+content+section(t('inspect.params'),JSON.stringify(params,null,2))+transport+
    section(t('inspect.fullBody'),JSON.stringify(body,null,2),false,'rawBody')
}
