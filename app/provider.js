import {assert,object,string} from './domain.js';

export const roles = ['stage','narration','review','author','art','image','vision','aside'];
export const roleNames = {stage:'Mise en scène',narration:'Narration',review:'Continuité et mémoire',author:'Atelier du Livre',art:'Direction artistique',image:'Illustration',vision:'Lecture multimodale',aside:'Coulisses'};
export const defaults = () => ({
  profiles:[{id:'router',name:'OpenRouter',base:'https://openrouter.ai/api/v1',kind:'router'},{id:'openai',name:'OpenAI',base:'https://api.openai.com/v1',kind:'openai'}],
  routes:Object.fromEntries(roles.map(r=>[r,{profile:'router',model:'',format:'prompt'}])),
  stream:true, imageStyle:'keywords',vision:false
});
export function baseUrl(input) {
  const u = new URL(input);
  assert(u.protocol==='https:' && !u.username && !u.password && !u.hash && !u.search,'Adresse HTTPS sans identifiants requise.');
  return u.href.replace(/\/+$/,'');
}
// Incremental SSE framing, independent of HTTP chunk, UTF-8 character and CRLF boundaries.
export class EventStream {
  constructor(onToken=()=>{}) {
    this.pending='';this.data=[];this.prose='';this.tools=[];this.onToken=onToken;this.finished=null;this.done=false;
  }
  feed(chunk) {
    this.pending+=chunk;
    for (;;) {
      const n=this.pending.search(/[\r\n]/);
      if (n<0 || (this.pending[n]==='\r' && n+1===this.pending.length)) return;
      const line=this.pending.slice(0,n);
      this.pending=this.pending.slice(n+(this.pending.slice(n,n+2)==='\r\n'?2:1));
      if (!line) this.dispatch();
      else if (line.startsWith('data:')) this.data.push(line.slice(5).replace(/^ /,''));
    }
  }
  dispatch() {
    if (!this.data.length) return;
    const data=this.data.join('\n');this.data=[];
    if (data==='[DONE]') {this.done=true;return;}
    assert(!this.done,'Événement reçu après la fin du flux.');
    const packet=JSON.parse(data);
    assert(!packet.error,packet.error?.message || 'Erreur pendant le flux.');
    if (packet.usage) this.usage=packet.usage;
    const c=packet.choices?.find(x=>x.index===0 || x.index===undefined);
    if (!c) return;
    if (c.finish_reason) this.finished=c.finish_reason;
    const delta=c.delta || {};
    assert(!delta.refusal,'Le modèle a refusé la génération.');
    if (typeof delta.content==='string') {this.prose+=delta.content;this.onToken(delta.content);}
    for (const t of delta.tool_calls || []) {
      const dest=this.tools[t.index] ||= {name:'',args:''};
      dest.name+=t.function?.name || '';dest.args+=t.function?.arguments || '';
    }
  }
  result() {
    this.feed('\n\n');
    assert(this.done,'Flux interrompu avant [DONE].');
    return complete(this.prose,this.finished,this.tools,this.usage);
  }
}
function complete(prose,stop,tools,usage) {
  assert(stop==='stop' || stop==='tool_calls','Génération incomplète ('+(stop || 'fin absente')+').');
  if (tools.length) {
    assert(tools.length===1 && tools[0].name==='submit','Appel d’outil inattendu.');
    prose=tools[0].args;
  }
  assert(string(prose),'Le fournisseur a renvoyé un contenu vide.');
  assert(!/^\s*(?:data:\s*\{|data:\s*\[DONE\])/m.test(prose),'Enveloppe SSE imbriquée dans le contenu.');
  return {text:prose,usage:usage || null,tools};
}
export function unpack(raw,type='') {
  if (type.includes('text/event-stream') || /^(?::|data:|event:)/m.test(raw.trimStart())) {
    const s=new EventStream();s.feed(raw);return s.result();
  }
  const p=JSON.parse(raw);
  assert(!p.error,p.error?.message || 'Erreur fournisseur.');
  const c=p.choices?.[0], msg=c?.message;
  assert(msg && !msg.refusal,'Réponse absente ou refusée.');
  const calls=(msg.tool_calls || []).map(x=>({name:x.function?.name,args:x.function?.arguments}));
  return complete(msg.content,c.finish_reason,calls,p.usage);
}
export const jsonObject = {type:'object',additionalProperties:true};
export function chatBody(profile,route,messages,schema,stream) {
  assert(string(route.model),'Choisissez un modèle dans les paramètres IA.');
  const body={model:route.model,messages,stream};
  if (stream) body.stream_options={include_usage:true};
  if (schema) {
    if (route.format==='schema') body.response_format={type:'json_schema',json_schema:{name:'result',schema,strict:false}};
    if (route.format==='tool') {
      body.tools=[{type:'function',function:{name:'submit',description:'Soumettre le résultat structuré.',parameters:schema}}];
      body.tool_choice={type:'function',function:{name:'submit'}};
    }
    if (route.format==='json') body.response_format={type:'json_object'};
    if (profile.kind==='router' && route.format!=='prompt') body.provider={require_parameters:true};
  }
  return body;
}

const browserKeys=new Map();
export function setKey(profile,key) {
  const base=baseUrl(profile.base);
  if (globalThis.Domolia) {
    const error=Domolia.setKey(base,key);
    if (error) throw Error(error);
  } else if (key) browserKeys.set(base,key); else browserKeys.delete(base);
}
const pending=new Map();
globalThis.domoliaReceive=(id,event,value)=>{
  const p=pending.get(id);if (!p) return;
  if (event==='chunk') {p.chunks.push(value);p.onChunk?.(value);return;}
  if (event==='error') p.reject(Object.assign(Error(value),{partial:p.chunks.join('')}));
  else p.resolve({raw:p.chunks.join(''),...JSON.parse(value)});
};
export async function transport(profile,path,body,signal,onChunk) {
  signal?.throwIfAborted();
  const base=baseUrl(profile.base);
  if (globalThis.Domolia) {
    const id=crypto.randomUUID(), cancel=()=>Domolia.cancel(id);
    try {
      return await new Promise((resolve,reject)=>{
        pending.set(id,{resolve,reject,chunks:[],onChunk});
        signal?.addEventListener('abort',cancel,{once:true});
        Domolia.request(id,base,path,body===null?'':JSON.stringify(body));
      });
    } finally {pending.delete(id);signal?.removeEventListener('abort',cancel);}
  }
  const headers={'Content-Type':'application/json'};
  if (browserKeys.has(base)) headers.Authorization='Bearer '+browserKeys.get(base);
  const r=await fetch(base+path,{method:body===null?'GET':'POST',headers,body:body===null?undefined:JSON.stringify(body),signal,redirect:'error'});
  const type=r.headers.get('content-type') || '';
  if (!onChunk || !r.body) return {status:r.status,type,raw:await r.text()};
  const reader=r.body.getReader(),decoder=new TextDecoder(),chunks=[];
  try {
    for (;;) {
      const {done,value}=await reader.read();if(done)break;
      const chunk=decoder.decode(value,{stream:true});chunks.push(chunk);onChunk(chunk);
    }
    const last=decoder.decode();chunks.push(last);if(last)onChunk(last);
  } catch(e) {throw Object.assign(e,{partial:chunks.join('')});}
  return {status:r.status,type,raw:chunks.join('')};
}
export function decodeJson(text) {
  const val=JSON.parse(text);
  assert(object(val),'Objet JSON attendu.');return val;
}

