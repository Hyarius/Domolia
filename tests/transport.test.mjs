import test from 'node:test';
import assert from 'node:assert/strict';
import {EventStream,unpack,chatBody,baseUrl} from '../app/provider.js';
import {Operation} from '../app/engine.js';
import {defaults} from '../app/provider.js';
const packet=(delta,finish_reason=null)=>'data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\r\n\r\n';
const flux=': keepalive\r\n\r\n'+packet({content:'Le '})+packet({content:'phare 🐟'},'stop')+'data: {"choices":[],"usage":{"total_tokens":12}}\r\n\r\ndata: [DONE]\r\n\r\n';
test('every split across frames yields only final literary text and usage',()=>{
 for(let i=0;i<=flux.length;i++){const e=new EventStream();e.feed(flux.slice(0,i));e.feed(flux.slice(i));const r=e.result();assert.equal(r.text,'Le phare 🐟');assert.equal(r.usage.total_tokens,12);}
});
test('tool fragments reconstruct one permitted structured result',()=>{
 const r=unpack(packet({tool_calls:[{index:0,function:{name:'sub',arguments:'{"x"'}}]})+packet({tool_calls:[{index:0,function:{name:'mit',arguments:':1}'}}]},'tool_calls')+'data: [DONE]\n\n');assert.deepEqual(JSON.parse(r.text),{x:1});
});
test('premature end, provider errors, truncation and nested SSE fail closed',()=>{
 for(const r of [flux.split('data: [DONE]')[0],packet({content:'abc'},'length')+'data: [DONE]\n\n','data: {"error":{"message":"quota"}}\n\n',JSON.stringify({choices:[{message:{content:'data: {"choices":[]}'},finish_reason:'stop'}]})])assert.throws(()=>unpack(r));
});
test('credential URLs and capability-aware structured outputs',()=>{
 assert.throws(()=>baseUrl('http://example.org'));assert.throws(()=>baseUrl('https://key@example.org'));assert.throws(()=>baseUrl('https://host/?key=x'));
 const body=chatBody({kind:'router'},{model:'text',format:'tool'},[],{type:'object'},true);assert.equal(body.provider.require_parameters,true);assert.equal(body.tools[0].function.name,'submit');
});
test('invalid HTTP 200 is logged, repaired once and never published as a book',async()=>{
 const cfg=defaults();cfg.routes.author.model='test';
 const rows=[],store={put:async(s,v)=>rows.push([s,structuredClone(v)]),write:async()=>assert.fail('must not commit')};
 const send=async()=>({status:200,type:'application/json',raw:JSON.stringify({choices:[{message:{content:'{'},finish_reason:'stop'}]})});
 const op=new Operation(store,cfg,'book',null,{},()=>{},send);
 await assert.rejects(op.run(()=>op.ask('author','contract',{},x=>x)));assert.equal(op.record.state,'failed');
 assert.equal(rows.filter(([s,v])=>s==='calls' && v.validation==='rejeté').length,2);
});
test('cancel after response cannot publish a turn',async()=>{
 const cfg=defaults();cfg.routes.narration.model='test';let committed=false;
 const store={put:async()=>{},write:async()=>{committed=true;}};
 const op=new Operation(store,cfg,'turn','r',{},()=>{},async()=>{op.abort.abort();return {status:200,type:'',raw:'{}'};});
 await assert.rejects(op.run(()=>op.ask('narration','n','x')));assert.equal(op.record.state,'interrupted');assert.equal(committed,false);
});
