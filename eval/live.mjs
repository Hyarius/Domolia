import fs from 'node:fs/promises';
import {Operation,play} from '../app/engine.js';
import {newRun} from '../app/domain.js';
import {defaults,unpack} from '../app/provider.js';
import {examples} from '../app/seeds.js';
const config=defaults(),model=process.env.DOMOLIA_EVAL_MODEL,base=process.env.DOMOLIA_EVAL_BASE;
if(!model || !base) throw Error('Variables DOMOLIA_EVAL_MODEL et DOMOLIA_EVAL_BASE requises.');
const cases=JSON.parse(await fs.readFile(new URL('scenarios.json',import.meta.url)));
const selected=(process.env.DOMOLIA_EVAL_CASES || 'quotidien,voix').split(',');
const output=[];
for(const s of cases.filter(s=>selected.includes(s.id))) {
  const traces=[];
  const store={put:async(table,value)=>{if(table==='calls' && value.duration!==undefined)traces.push(structuredClone(value));},write:async()=>{}};
  for(const route of Object.values(config.routes)){route.model=model;route.format=process.env.DOMOLIA_EVAL_FORMAT || 'schema';}
  const submit=async(profile,path,body,signal)=>{
    const headers={'Content-Type':'application/json'};
    if(process.env.DOMOLIA_EVAL_KEY)headers.Authorization='Bearer '+process.env.DOMOLIA_EVAL_KEY;
    const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body),signal});
    return {status:r.status,raw:await r.text(),type:r.headers.get('content-type') || ''};
  };
  const book=examples.find(b=>b.id===s.book), run=newRun(book);
  if(s.history) for(let i=0;i<s.history;i++)run.turns.push({id:'archive-'+i,action:'Je passe au guichet.',prose:i?'La tournée suit son cours.':'Le code de la lettre est Écume-47.',facts:i?[]:[{id:'code',kind:'state',key:'code-lettre',value:'Écume-47',owner:'world',witnesses:['alma'],source:'prose',quote:'Écume-47'}],present:['alma']});
  const op=new Operation(store,config,'turn',run.id,{action:s.action},()=>{},submit);
  const item={scenario:s.id,model,action:s.action,criteria:s.criteria};
  try {const result=await play(op,run,s.action);item.passage=result.turns.at(-1).prose;item.facts=result.turns.at(-1).facts;}
  catch(e){item.error=e.message;}
  item.calls=traces.map(c=>({role:c.role,duration:c.duration,usage:c.usage,validation:c.validation,error:c.error,output:c.parsed?.text ?? readable(c)}));
  output.push(item);
  await fs.writeFile(process.env.DOMOLIA_EVAL_OUTPUT || 'eval/results.json',JSON.stringify(output,null,2)+'\n');
  console.log(s.id,item.error || 'passage validé');
}


function readable(call) {
  try {return unpack(call.response,call.contentType).text;}
  catch {return call.response || null;}
}
