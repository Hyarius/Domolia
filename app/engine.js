import {contractFor} from './contracts.js';
import {assert,object,string,strings,uid,propose,bookFields,castFields,sceneContext,people,perspective,project,lastAnchor,validateFacts,validateBook} from './domain.js';
import {rolesText as prompt} from './prompts.js';
import {chatBody,decodeJson,unpack,transport,EventStream} from './provider.js';

export const bookContract={text:['title','premise (obligatoire)','lore','voice','art'],localImage:['cover'],textLists:['places','rules','groups','relations','history','threads','secrets','openings'],cast:{fields:castFields,lists:['knowledge','secrets','references'],required:['id','name']}};
const message=(role,content)=>({role,content});
const json=value=>JSON.stringify(value);
export const changedRun=(value,expected)=>({store:'runs',expected,value:{...value,rev:(expected ?? 0)+1,updated:Date.now()}});
export class Operation {
  constructor(store,config,kind,scope,input,notify=()=>{},send=transport) {
    this.store=store;this.config=structuredClone(config);this.notify=notify;this.send=send;
    this.abort=new AbortController();
    this.record={id:uid(),kind,scope,input,state:'preparing',started:Date.now(),steps:[]};
  }
  async state(state,detail) {
    Object.assign(this.record,{state,detail});
    if (detail) this.record.steps.push({state,detail,time:Date.now()});
    await this.store.put('ops',this.record);this.notify(this.record);
  }
  async run(work) {
    await this.state('preparing','Préparation');
    try {
      const {items=[],result}=await work();
      this.abort.signal.throwIfAborted();
      const completed={...this.record,state:'done',ended:Date.now(),detail:'Terminé'};
      await this.store.write([...items,{store:'ops',value:completed}]);this.record=completed;this.notify(completed);
      return result;
    } catch (e) {
      this.record.error=String(e.message || e);this.record.ended=Date.now();
      await this.state(this.abort.signal.aborted?'interrupted':'failed',this.record.error);throw e;
    }
  }
  route(role) {
    const route=this.config.routes[role];
    const profile=this.config.profiles.find(p=>p.id===route?.profile);
    assert(profile && string(route.model),'Configurez le modèle « '+role+' » dans les paramètres IA.');
    return {route,profile};
  }
  async exchange(role,profile,path,body,read) {
    this.abort.signal.throwIfAborted();
    const rec={id:uid(),operation:this.record.id,scope:this.record.scope,role,provider:profile.name,url:profile.base+path,method:body===null?'GET':'POST',headers:{'Content-Type':'application/json'},request:body,started:Date.now()};
    await this.state('running',role+' · '+(body?.model || 'catalogue'));
    await this.store.put('calls',rec);
    try {
      let preview='',last=0;
      const stream=role==='narration' && body.stream?new EventStream(piece=>{
        preview+=piece;
        if(Date.now()-last>150){last=Date.now();this.notify({...this.record,preview});}
      }):null;
      const r=await this.send(profile,path,body,this.abort.signal,stream?chunk=>{
        try {stream.feed(chunk);} catch { /* The full frame validator records transport errors below. */ }
      }:undefined);
      Object.assign(rec,{response:r.raw,status:r.status,contentType:r.type});
      this.abort.signal.throwIfAborted();
      if (r.status<200 || r.status>=300) {
        const advice=r.status===413 || /context.length|context_length|max.*context/i.test(r.raw)
          ? ' Le contexte dépasse la capacité de cette route. Sélectionnez un modèle à fenêtre plus large puis reprenez la demande.'
          : r.status===429?' Limite fournisseur atteinte. La demande peut être reprise dans Activité IA.':'';
        throw Error('HTTP '+r.status+' · '+r.raw.slice(0,350)+advice);
      }
      const parsed=await read(r);
      rec.parsed=parsed;rec.usage=parsed?.usage ?? null;rec.cost=rec.usage?.cost ?? null;rec.validation='accepté';
      return parsed;
    } catch(e) {if(e.partial)rec.response=e.partial;rec.validation='rejeté';rec.error=String(e.message || e);throw e;}
    finally {rec.duration=Date.now()-rec.started;await this.store.put('calls',rec);}
  }
  async ask(role,instructions,payload,validate=null,schema=contractFor(instructions)) {
    const {profile,route}=this.route(role);
    let feedback=null;
    for (let attempt=0;attempt<(validate?2:1);attempt++) {
      let content=typeof payload==='string'?payload:json(payload);
      if (['stage','narration'].includes(role) && payload.action) content+='\n\nInitiative à laquelle répondre maintenant : « '+payload.action+' »';
      const messages=[message('system',instructions),message('user',content)];
      if (feedback) messages.push(message('user',feedback));
      const body=chatBody(profile,route,messages,validate?schema:null,this.config.stream);
      let invalid=false;
      try {
        const data=await this.exchange(role,profile,'/chat/completions',body,r=>{
          const parsed=unpack(r.raw,r.type);
          try {parsed.value=validate?validate(decodeJson(parsed.text)):parsed.text.trim();}
          catch(e) {invalid=true;feedback='Reprends la réponse complète. Validation : '+e.message+'\nRéponse précédente : '+parsed.text;throw e;}
          return parsed;
        });
        return data.value;
      } catch(e) {
        if (!invalid || attempt || this.abort.signal.aborted) throw e;
        await this.state('repairing',feedback.split('\n')[0]);
      }
    }
  }
}

function stageResult(v,run) {
  assert(strings(v.present) && Array.isArray(v.discoveries) && string(v.direction),'Plan de scène incomplet.');
  validateBook({version:2,premise:'validation',cast:v.discoveries});
  const known=new Map(people(run).map(c=>[c.id,c]));
  const discoveries=[],alreadyKnown=[];
  for(const candidate of v.discoveries) {
    const old=known.get(candidate.id);
    if (!old) discoveries.push(candidate);
    else {
      assert(Object.entries(candidate).every(([k,x])=>JSON.stringify(old[k])===JSON.stringify(x)),
        'La fiche existante de '+candidate.id+' a été modifiée dans discoveries. Retirez-la de cette liste.');
      alreadyKnown.push(candidate.id);
    }
  }
  assert(v.present.every(id=>known.has(id) || discoveries.some(c=>c.id===id)), 'Identifiant présent sans fiche connue.');
  return {...v,discoveries,alreadyKnown};
}
const issues=v=>{assert(strings(v.issues),'Liste des incohérences attendue.');return v;};
// A closed recall question about an established code must not gain a competing identifier.
export function identifierIssues(action, prose, context) {
  if (!/\bcode\b/iu.test(action)) return [];
  const established=context.current.filter(f=>f.owner==='world' && f.kind==='state' && /code/iu.test(f.key));
  if (established.length!==1) return [];
  const identifiers=prose.match(/\p{L}{2,}[-‐‑]\d{2,}/gu) || [];
  const sources=JSON.stringify([context.canon,context.current,context.recent,context.recall,action]);
  return [...new Set(identifiers)].filter(id=>!sources.includes(id)).map(id=>
    'La question porte sur le code établi « '+established[0].value+' ». La réponse introduit « '+id+' » sans source.');
}

export function agencyIssues(prose,facts,prior) {
  const issues=[];
  for(const f of facts) {
    if(f.owner==='player' && ['intent','belief'].includes(f.kind) && f.source==='prose' &&
       !prior.some(p=>p.owner===f.owner && p.kind===f.kind && p.value===f.value)) {
      issues.push('Le passage attribue au joueur une nouvelle pensée ou intention : « '+f.quote+' ».');
    }
  }
  for(const line of prose.split(/\n+/)) {
    if(/^\s*(?:(?:et|mais|alors)\s+)?(?:tu (?:décides de|comprends que|te promets de|sais que tu dois)|vous (?:décidez de|comprenez que|vous promettez de))/iu.test(line)) {
      issues.push('Rendre au joueur cette décision ou interprétation : « '+line.trim()+' ».');
    }
  }
  return [...new Set(issues)];
}
export function sourcePassages(action,prose) {
  return Object.entries({action,prose}).flatMap(([source,body])=>{
    const segments=body.match(/[^.!?…\n]+[.!?…]*|[.!?…]+/gu) || [body];
    return segments.map(q=>q.trim()).filter(Boolean).map((quote,i)=>({id:source[0]+(i+1),source,quote}));
  });
}
export async function play(op,run,action,{edited=null,fork=false}={}) {
  assert(string(action),'Écrivez votre initiative.');
  return op.run(async()=>{
    const context=sceneContext(run,action);
    const plan=await op.ask('stage',prompt.stage,context,v=>stageResult(v,run));
    const known=people(run);
    const actors=plan.present.map(id=>known.some(c=>c.id===id)?perspective(run,id):plan.discoveries.find(c=>c.id===id));
    const {secrets,cast,...publicCanon}=run.canon;
    const frame={canon:publicCanon,present:actors,direction:plan.direction,stakes:plan.stakes,action,recent:context.recent,recall:context.recall,preferences:run.preferences};
    let prose=edited ?? await op.ask('narration',prompt.narration,frame);
    const check=()=>{
      const actors=[...known,...plan.discoveries].map(c=>c.id);
      const evidence=sourcePassages(action,prose);
      const schema=structuredClone(contractFor(prompt.review));
      const fields=schema.properties.facts.items.properties;
      fields.owner={enum:['world','player',...actors]};
      fields.witnesses.items={enum:['player',...actors]};
      fields.evidence={enum:evidence.map(x=>x.id)};
      return op.ask('review',prompt.review,{context,plan,action,prose,evidence},v=>{
        issues(v);
        if(v.issues.length)return {...v,facts:[]};
        assert(Array.isArray(v.facts),'Relevé de mémoire absent.');
        const facts=v.facts.map(({evidence:id,...f})=>{
          const passage=evidence.find(x=>x.id===id);
          assert(passage,'Source numérotée inconnue.');
          return {...f,source:passage.source,quote:passage.quote};
        });
        validateFacts(facts,action,prose,actors);
        const agency=[...agencyIssues(prose,facts,context.current),...identifierIssues(action,prose,context)];
        return {...v,issues:agency,facts};
      },schema);
    };
    let report=await check();
    if (report.issues.length && edited===null) {
      await op.state('repairing',report.issues.join('\n'));
      prose=await op.ask('narration',prompt.narration,{...frame,draft:prose,corrections:report.issues});report=await check();
    }
    assert(!report.issues.length,'Relecture : '+report.issues.join(' · '));
    await op.state('validating','Validation du passage et de ses sources');
    const t={id:uid(),action,prose,present:plan.present,discoveries:plan.discoveries,facts:report.facts.map(f=>({...f,id:uid()})),operation:op.record.id,time:Date.now()};
    const entry=changedRun({...run,turns:[...run.turns,t]},fork?null:run.rev);
    return {items:[entry],result:entry.value};
  });
}
export async function workshop(op,book,request) {
  assert(string(request),'Décrivez votre idée.');
  return op.run(async()=>{
    const prior=book?.data || null;
    const brief=await op.ask('author',prompt.brief,{request,prior},v=>{assert(string(v.intent) && strings(v.constraints) && strings(v.sections),'Brief incomplet.');return v;});
    let critique=[];
    for (let i=0;i<2;i++) {
      const candidate=await op.ask('author',prompt.author,{request,brief,prior,contract:bookContract,critique},v=>{
        assert(string(v.summary),'Résumé du changement absent.');return {...v,data:propose(prior,v.changes)};
      });
      const audit=await op.ask('review',prompt.auditBook,{request,brief,prior,candidate:candidate.data},issues);
      if (!audit.issues.length) {
        const draft={id:uid(),base:book?.id || null,expected:book?.rev ?? null,data:candidate.data,summary:candidate.summary,operation:op.record.id};
        return {items:[{store:'drafts',value:draft}],result:draft};
      }
      critique=audit.issues;await op.state('repairing',critique.join('\n'));
    }
    throw Error('Le Livre reste en révision : '+critique.join(' · '));
  });
}
export async function aside(op,run,question) {
  return op.run(async()=>{
    const operations=new Set(run.turns.map(t=>t.operation));
    const calls=(await op.store.all('calls')).filter(c=>operations.has(c.operation) || c.scope===run.id).map(c=>({id:c.id,role:c.role,model:c.request?.model,validation:c.validation,error:c.error}));
    const answer=await op.ask('aside',prompt.aside,{history:run.asides,question,context:sceneContext(run,question),timeline:run.turns.map(({id,action,prose})=>({id,action,prose})),images:run.images.map(({plan,verdict,turn})=>({plan,verdict,turn})),calls},v=>{
      assert(string(v.answer),'Réponse hors-jeu absente.');
      if (v.correction!=null) assert(project(run).history.some(f=>f.id===v.correction.fact) && string(v.correction.value),'Correction sans source.');return v;
    });
    const row={...answer,id:uid(),question,anchor:lastAnchor(run),operation:op.record.id};
    const entry=changedRun({...run,asides:[...run.asides,row]},run.rev);
    return {items:[entry],result:entry.value};
  });
}

