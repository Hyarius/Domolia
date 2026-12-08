import {contractFor} from './contracts.js';
import {assert,object,string,strings,uid,people,project} from './domain.js';
import {rolesText as prompt} from './prompts.js';
import {changedRun} from './engine.js';
import {checkImage} from './storage.js';
import {unpack,decodeJson,chatBody} from './provider.js';

export function visiblePlan(v,cast) {
  assert(Array.isArray(v.subjects) && strings(v.objects) && ['setting','framing','light','composition'].every(k=>string(v[k])),'Composition visuelle incomplète.');
  const ids=new Set();
  for (const s of v.subjects) {
    assert(cast.some(c=>c.id===s.id) && !ids.has(s.id),'Sujet visuel inconnu ou dupliqué.');
    ids.add(s.id);
    assert(['expression','pose','action','clothing','position'].every(k=>typeof s[k]==='string'),'Fiche visuelle incomplète.');
  }
  return v;
}
export function renderPrompt(plan,cast,art,style) {
  const subjects=plan.subjects.map(s=>[cast.find(c=>c.id===s.id)?.appearance,s.clothing,s.expression,s.pose,s.action,s.position].filter(Boolean).join(', '));
  const parts=[art,...subjects,plan.setting,...plan.objects,plan.framing,plan.light,plan.composition].filter(Boolean);
  return parts.join(style==='keywords'?'; ':'. ');
}
function imageData(raw) {
  const packet=JSON.parse(raw);
  assert(!packet.error,packet.error?.message || 'Échec de génération.');
  const b64=packet.data?.[0]?.b64_json;
  assert(string(b64),'Le fournisseur doit renvoyer les octets de l’image.');
  const mime=b64.startsWith('iVBOR')?'png':b64.startsWith('/9j/')?'jpeg':b64.startsWith('UklGR')?'webp':null;
  assert(mime,'Format image non reconnu.');
  return {data:'data:image/'+mime+';base64,'+b64,usage:packet.usage};
}
export async function illustrate(op,run,turnId,feedback='') {
  return op.run(async()=>{
    const index=run.turns.findIndex(t=>t.id===turnId);assert(index>=0,'Passage absent.');
    const turns=run.turns.slice(0,index+1),anchors=new Set(turns.map(t=>t.id));
    const past={...run,turns,edits:run.edits.filter(e=>e.anchor===null || anchors.has(e.anchor))};
    const t=past.turns.at(-1), cast=people(past).filter(c=>t.present.includes(c.id));
    const prior=run.images.filter(i=>past.turns.some(t=>t.id===i.turn));
    const art=run.art ?? run.canon.art ?? 'Illustration littéraire';
    const plan=await op.ask('art',prompt.art,{passage:t.prose,cast,temporary:project(past).current.filter(f=>['appearance','state'].includes(f.kind)),previous:prior.slice(-3).map(i=>i.plan),art,feedback},v=>visiblePlan(v,cast));
    const final=renderPrompt(plan,cast,art,op.config.imageStyle), refs=[];
    for (const s of plan.subjects) {
      const c=cast.find(c=>c.id===s.id);
      for (const id of c.references || []) {
        const media=await op.store.get('media',id);assert(media || id.startsWith('cover:'),'Portrait de référence introuvable.');
        let data=media?.data;
        if (!data) {
          assert(/^cover:[\w-]+$/.test(id),'Référence embarquée invalide.');
          const res=await fetch('covers/'+id.slice(6)+'.webp');assert(res.ok,'Portrait embarqué absent.');
          data=await new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=no;res.blob().then(b=>reader.readAsDataURL(b),no);});
        }
        refs.push({id,actor:c.id,data});
      }
    }
    const {profile,route}=op.route('image');
    const body={model:route.model,prompt:final};let path='/images/generations';
    if (profile.kind==='router') {
      path='/images';
      const limits=await op.exchange('image.catalog',profile,'/images/models',null,r=>{
        const m=JSON.parse(r.raw).data?.find(x=>x.id===route.model);assert(m,'Modèle absent du catalogue image.');
        return m.supported_parameters?.input_references || {min:0,max:0};
      });
      assert(refs.length>=(limits.min || 0) && refs.length<=(limits.max || 0),'Le modèle image accepte de '+(limits.min || 0)+' à '+(limits.max || 0)+' références, la scène en fournit '+refs.length+'.');
      if (refs.length) body.input_references=refs.map(r=>({type:'image_url',image_url:{url:r.data}}));
    } else {
      if (refs.length) {
        assert(profile.kind==='openai' && route.model.startsWith('gpt-image'),'Choisissez un modèle compatible avec les références visuelles de cette scène.');
        path='/images/edits';body.images=refs.map(r=>({image_url:r.data}));
      } else if (!route.model.startsWith('gpt-image')) body.response_format='b64_json';
    }
    const output=await op.exchange('image',profile,path,body,async r=>{const out=imageData(r.raw);await checkImage(out.data);return out;});
    let verdict={verdict:'unreviewed',observations:[]};
    if (op.config.vision) {
      const {profile:vp,route:vr}=op.route('vision');
      const content=[{type:'text',text:JSON.stringify({plan,cast,art,referenceOrder:refs.map(r=>r.actor)})},...[output,...refs].map(r=>({type:'image_url',image_url:{url:r.data}}))];
      const req=chatBody(vp,vr,[{role:'system',content:prompt.vision},{role:'user',content}],contractFor(prompt.vision),false);
      verdict=await op.exchange('vision',vp,'/chat/completions',req,r=>{
        const decoded=unpack(r.raw,r.type), v=decodeJson(decoded.text);
        assert(['accept','revise'].includes(v.verdict) && strings(v.observations),'Avis visuel invalide.');return {...v,usage:decoded.usage};
      });
    }
    const id=uid(), item={id,turn:turnId,plan,prompt:final,refs:refs.map(({id,actor})=>({id,actor})),media:id,verdict,operation:op.record.id};
    const entry=changedRun({...run,images:[...run.images,item]},run.rev);
    return {items:[{store:'media',value:{id,data:output.data}},entry],result:entry.value};
  });
}

