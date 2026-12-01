import {rolesText} from './prompts.js';
import {kinds} from './domain.js';
const text={type:'string'};
const list=items=>({type:'array',items});
const texts=list(text);
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const actor=obj({id:text,name:text,identity:text,appearance:text,voice:text,motives:text,knowledge:texts,secrets:texts,references:texts},['id','name']);
const fact=obj({kind:{enum:kinds},key:text,value:text,owner:text,witnesses:texts,source:{enum:['action','prose']},quote:text});
const changes={};
for(const k of ['title','premise','lore','voice','art','cover'])changes[k]={anyOf:[text,{type:'null'}]};
for(const k of ['rules','places','groups','relations','history','threads','secrets','openings'])changes[k]={anyOf:[texts,{type:'null'}]};
changes.cast={anyOf:[list(actor),{type:'null'}]};
const schemas=new Map([
 [rolesText.stage,obj({present:texts,discoveries:list(actor),direction:text,stakes:text})],
 [rolesText.review,obj({issues:texts,facts:list(fact)})],
 [rolesText.brief,obj({intent:text,constraints:texts,sections:texts})],
 [rolesText.author,obj({changes:obj(changes,[]),summary:text})],
 [rolesText.auditBook,obj({issues:texts})],
 [rolesText.art,obj({subjects:list(obj({id:text,expression:text,pose:text,action:text,clothing:text,position:text})),setting:text,objects:texts,framing:text,light:text,composition:text})],
 [rolesText.aside,obj({answer:text,correction:{anyOf:[{type:'null'},obj({fact:text,value:text})]}})],
 [rolesText.vision,obj({verdict:{enum:['accept','revise']},observations:texts})]
]);
export const contractFor=instructions=>schemas.get(instructions) || {type:'object'};

