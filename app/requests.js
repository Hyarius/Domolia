import { compose } from './art.js'
import { authorRequest } from './books.js'
import { e } from './parts.js'
import { begin, scene, rhythms, inputModes, narratorRequest, directorRequest, recapRequest } from './story.js'
import { endpoint, kinds } from './traces.js'

export const templates = {
  book:kinds.book, simple:'Livre · mode compatible',
  opening:'Ouverture de l’histoire', turn:'Réponse au joueur', continue:'Continuer', follow:'Continuer à nouveau',
  rewrite:'Autre version', next:'Nouvelle scène', resume:'Reprise après une coupure',
  recap:kinds.recap, checkpoint:'Résumé intermédiaire',
  director:'Image · préparation du texte', image:'Image · rendu automatique', manual:'Image · description manuelle',
  credits:kinds.credits, textModels:kinds.textModels, imageModels:kinds.imageModels
}

// Only the variable inputs are synthetic. The prompts and envelopes come from production builders.
export function example(kind, {models,art}, adult=false, pace=2, mode='auto') {
  const chat=body=>({op:'chat',body})
  if (['credits','textModels','imageModels'].includes(kind)) return {op:kind}
  if (kind==='book'||kind==='simple') return chat(authorRequest('{{idée}}',adult,models.text,kind==='simple'))
  if (kind==='image'||kind==='manual') {
    const data={shot:'{{cadrage}}',prompt:kind==='image'?'{{description générée}}':'{{ma description}}',
      details:kind==='image'?'{{détails de la scène et portraits visibles}}':'{{mes détails facultatifs}}'}
    return {op:'image',body:compose(data,models.image,adult,art).payload}
  }
  const person={name:'{{nom}}',appearance:'{{apparence}}',personality:'{{personnalité}}',history:'{{passé}}',voice:'{{voix}}'}
  const run=begin({title:'{{titre}}',genre:'{{genre}}',premise:'{{situation}}',brief:'{{idée initiale}}',
    hero:'{{héros}}',cast:'{{relations}}',direction:'{{consignes}}',people:[person],adult,pace})
  if (kind==='opening') return chat(narratorRequest(run,'',models.text))
  run.profiles=[{...person,appearance:'{{apparence corrigée}}'}]
  run.notes='{{faits épinglés}}'
  const current=run.scenes[0]
  current.title='{{scène}}'
  current.memory={summary:'{{résumé}}',cast:[{name:person.name,appearance:'{{traits}}',state:'{{état}}'}],threads:['{{fil en cours}}']}
  current.progress={continues:kind==='follow'?1:0,changes:['{{évolution}}']}
  current.lines=[
    {id:'1',role:'story',speaker:'Narrateur',text:'{{narration}}'},
    {id:'2',role:'player',text:'{{intervention précédente}}',mode},
    {id:'3',role:'story',speaker:person.name,text:'{{réplique}}'}
  ]
  if (kind==='director') {
    current.pictures=[{anchor:'1',shot:'{{plan précédent}}',identities:[{name:person.name,look:'{{traits illustrés}}'}]}]
    return chat(directorRequest(run,current,'3',models.text,art))
  }
  if (kind==='recap'||kind==='checkpoint') {
    run.pending=kind==='checkpoint'
    current.next=kind==='checkpoint'?current.title:'{{scène suivante}}'
    current.checkpoint=kind==='checkpoint'
    return chat(recapRequest(run,models.text))
  }
  if (kind==='next'||kind==='resume') {
    current.checkpoint=kind==='resume'
    run.scenes.push(scene(current.checkpoint?current.title:'{{scène suivante}}',current.memory))
  }
  const revision=kind==='rewrite'?{discarded:'{{version écartée}}',direction:'{{indication}}'}:null
  return chat(narratorRequest(run,kind==='turn'||revision?'{{intervention}}':'',models.text,mode,revision))
}

const select=(id,label,options,value)=>`<label class="field"><span>${label}</span><select id="${id}">
  ${Object.entries(options).map(([key,title])=>`<option value="${key}" ${key===value?'selected':''}>${e(title)}</option>`).join('')}
</select></label>`

export function templatePanel(review) {
  return `<div class="stack inspector"><h2>Requêtes IA</h2>
    ${select('reviewMode','Demander mon accord avant l’envoi',{image:'Images finales uniquement',all:'Chaque appel payant'},review)}
    <p class="hint">Le prompt de chaque image est toujours modifiable avant validation. Choisis « Chaque appel payant » pour vérifier aussi le texte, y compris la préparation des images et les résumés.</p>
    <h3>Modèles de requêtes</h3>
    <p class="hint">Aperçu local sans envoi. Les champs entre {{ }} varient selon l’histoire. Les modèles et le style sont ceux enregistrés sur cet appareil.</p>
    ${select('requestKind','Opération',templates,'book')}
    <div class="row" id="variants">
      ${select('requestAudience','Public',{general:'Tout public',adult:'Adulte'},'general')}
      ${select('requestPace','Rythme',rhythms.map(r=>r[0]),'2')}
    </div>
    <div id="requestModeField">${select('requestMode','Intervention',inputModes,'auto')}</div>
    <div id="requestExample" class="stack"></div></div>`
}

function section(title,value,open=false,cls='') {
  return `<details class="panel ${cls}" ${open?'open':''}><summary>${e(title)}</summary><pre>${e(value)}</pre></details>`
}

export function inspect(op,body) {
  const {method,path}=endpoint(op)
  const headers={Authorization:'Bearer [masqué]',Accept:body?.stream?'text/event-stream, application/json':'application/json'}
  if (body) headers['Content-Type']='application/json; charset=utf-8'
  const route=`<div class="destination"><strong>${e(body?.model || 'OpenUncensored')}</strong><small>https://api.openuncensored.com<br>${method} ${e(path)}</small></div>`
  const transport=section('En-têtes de l’application',JSON.stringify(headers,null,2))
  if (!body) return route+'<p>Aucun corps de requête.</p>'+transport
  const {messages,prompt,...params}=body
  const roles={system:'Consignes système',user:'Données envoyées',assistant:'Réponse précédente'}
  const content=messages?messages.map(({role,content},i)=>{
    let view=content
    if (role!=='system' && content.startsWith('{')) {
      try {view=JSON.stringify(JSON.parse(content),null,2)} catch { /* Free-form brief. */ }
    }
    return section(`${i+1} · ${roles[role]} (${role})`,view,i===0)
  }).join(''):section('Description finale',prompt,true)
  return route+content+section('Paramètres',JSON.stringify(params,null,2))+transport+
    section('Corps JSON complet',JSON.stringify(body,null,2),false,'rawBody')
}
