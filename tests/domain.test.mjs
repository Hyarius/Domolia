import test from 'node:test';
import assert from 'node:assert/strict';
import {propose,newRun,validateBook,project,perspective,forkRun,recall,validateFacts} from '../app/domain.js';
import {examples} from '../app/seeds.js';
import {sourcePassages} from '../app/engine.js';
import {renderPrompt,visiblePlan} from '../app/art.js';
const premise={version:2,premise:'Un quai.'};
test('minimal book and validated partial update preserve unrelated sections',()=>{
 const b={...premise,cast:[{id:'a',name:'A'}]};assert.deepEqual(validateBook(b),b);
 assert.deepEqual(propose(b,{title:'Le quai'}).cast,b.cast);assert.equal(b.title,undefined);
 for(const x of [{premise:null},{cast:[b.cast[0],b.cast[0]]},{cast:[{name:'a'}]},{id:'x'},{cover:'javascript:evil'}])assert.throws(()=>propose(b,x));
});
test('sessions pin independent canon snapshots',()=>{
 const b=structuredClone(examples[0]),r=newRun(b),other=newRun(b);
 b.data.title='Autre';r.canon.title='Partie';assert.equal(other.canon.title,'La dernière levée');
});
const f=(id,value,owner='world',kind='state',witnesses=['alma'])=>({id,key:'cle',value,owner,kind,witnesses,source:'prose',quote:'une clé'});
test('projection retains provenance, perspective and distinct speech acts',()=>{
 const r=newRun(examples[0]);r.turns=[{id:'one',facts:[f('a','dehors'),f('b','dedans','player','belief',[])]},{id:'two',facts:[f('c','rentrée')]}];
 const p=project(r);assert.equal(p.history.length,3);assert.equal(p.current.length,2);assert.equal(p.current.at(0).supersedes,'a');assert.deepEqual(perspective(r,'alma').facts.map(f=>f.id),['c']);
 assert.throws(()=>validateFacts([f('x','clé','world','intent')],'','une clé',['alma']));
 assert.throws(()=>validateFacts([f('x','clé')],'','rien',['alma']));
});
test('rewind excludes future memories, corrections, images and asides',()=>{
 const r=newRun(examples[0]);r.turns=[{id:'a',facts:[f('f','origine')]},{id:'b',facts:[]}];r.edits=[{fact:'f',value:'autre',anchor:'b'}];r.images=[{turn:'b'}];r.asides=[{anchor:'b'}];
 const fork=forkRun(r,1);assert.equal(project(fork).current[0].value,'origine');assert.equal(fork.images.length+fork.asides.length,0);assert.equal(r.turns.length,2);
});
test('old information survives 40 turns and remains attributable',()=>{
 const r=newRun(examples[0]);for(let i=0;i<40;i++)r.turns.push({id:String(i),action:'Attendre.',prose:i?'La marée monte.':'La lettre porte le code Écume-47.',facts:[]});
 assert.equal(recall(r,'code de la lettre')[0].id,'0');
});
test('numbered evidence resolves exact accents, punctuation and apostrophes',()=>{
 const passages=sourcePassages("Qu’est-ce ?",'« Là ! »\nLa clé est rouge.');
 assert(passages.every(s=>(s.source==='action'?'Qu’est-ce ?':'« Là ! »\nLa clé est rouge.').includes(s.quote)));
});
test('art includes durable appearance, visible action and composition',()=>{
 const cast=examples[0].data.cast;
 const p={subjects:[{id:'alma',action:'boit',expression:'calme',pose:'assise',clothing:'ciré',position:'à gauche'}],objects:['tasse'],setting:'guichet',light:'aube',framing:'plan moyen',composition:'triangle'};
 const out=renderPrompt(visiblePlan(p,cast),cast,'gouache','keywords');assert.match(out,/argenté/);assert.match(out,/; guichet;/);assert.throws(()=>visiblePlan({...p,subjects:[{id:'intrus'}]},cast));
});
test('a sourced recall cannot silently acquire a competing invented code',async()=>{
 const {identifierIssues}=await import('../app/engine.js');
 const context={canon:{},current:[{owner:'world',kind:'state',key:'code-lettre',value:'Écume-47'}],recent:[],recall:[]};
 assert.equal(identifierIssues('Quel est le code ?', 'Mareille-23 ou Écume-47 ?',context).length,1);
 assert.deepEqual(identifierIssues('Quel est le code ?', 'Écume-47.',context),[]);
});
