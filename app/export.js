import {project} from './domain.js';
const utf8=new TextEncoder();
const json=x=>utf8.encode(JSON.stringify(x,null,2));
const table=Uint32Array.from({length:256},(_,c)=>{for(let n=0;n<8;n++) c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc(bytes) {let c=0xffffffff;for(const b of bytes)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function zip(entries) {
  const parts=[],central=[];let offset=0,centralSize=0;
  function header(length,fn) {
    const a=new Uint8Array(length),d=new DataView(a.buffer);
    fn((pos,val)=>d.setUint16(pos,val,true),(pos,val)=>d.setUint32(pos,val,true));return a;
  }
  for(const [name,data] of entries) {
    const n=utf8.encode(name), checksum=crc(data),len=data.length;
    const h=header(30,(s,l)=>{l(0,0x04034b50);s(4,20);s(6,0x800);s(12,33);l(14,checksum);l(18,len);l(22,len);s(26,n.length);});
    const c=header(46,(s,l)=>{l(0,0x02014b50);s(4,20);s(6,20);s(8,0x800);s(14,33);l(16,checksum);l(20,len);l(24,len);s(28,n.length);l(42,offset);});
    parts.push(h,n,data);central.push(c,n);offset+=h.length+n.length+len;centralSize+=c.length+n.length;
  }
  const end=header(22,(s,l)=>{l(0,0x06054b50);s(8,entries.length);s(10,entries.length);l(12,centralSize);l(16,offset);});
  return new Blob([...parts,...central,end],{type:'application/zip'});
}
export async function dossier(store,run,sections) {
  const items=[['version.json',json({format:2,app:'2.0.0-preview.1',exported:new Date().toISOString(),sections})]];
  const add=(name,data)=>items.push([name+'.json',json(data)]);
  if(sections.includes('book')) add('livre',run.canon);
  if(sections.includes('story')) add('histoire',run.turns.map(({id,action,prose,time,present})=>({id,action,prose,time,present})));
  if(sections.includes('aside')) add('coulisses',run.asides);
  if(sections.includes('memory')) add('memoire',{...project(run),edits:run.edits});
  if(sections.includes('calls')) {
    const related=new Set([...(run.bookOperations || []),...[...run.turns,...run.asides,...run.images].map(t=>t.operation)]);
    const ops=(await store.all('ops')).filter(o=>o.scope===run.id || related.has(o.id) || o.scope===run.bookId);
    const ids=new Set(ops.map(o=>o.id));add('operations',ops);
    add('echanges',(await store.all('calls')).filter(c=>ids.has(c.operation)));
  }
  if(sections.includes('images')) {
    add('illustrations',run.images);
    const ids=new Set([...run.images.map(i=>i.media),...run.images.flatMap(i=>i.refs.map(r=>r.id)),...(run.canon.cast || []).flatMap(c=>c.references || [])]);
    if(run.canon.cover?.startsWith('media:'))ids.add(run.canon.cover.slice(6));
    if(run.canon.cover?.startsWith('covers/')) ids.add('cover:'+run.canon.cover.slice(7,-5));
    for(const id of ids) {
      if(/^cover:[\w-]+$/.test(id)) {
        const r=await fetch('covers/'+id.slice(6)+'.webp');if(!r.ok)throw Error('Référence embarquée absente.');
        items.push(['images/'+id.replace(':','-')+'.webp',new Uint8Array(await r.arrayBuffer())]);continue;
      }
      const media=await store.get('media',id);if(!media)throw Error('Média manquant : '+id);
      const [type,data]=media.data.split(',');
      items.push(['images/'+id+'.'+type.split('/')[1].split(';')[0],Uint8Array.from(atob(data),c=>c.charCodeAt(0))]);
    }
  }
  return zip(items);
}
export async function saveZip(blob) {
  if(globalThis.Domolia) {
    const bytes=new Uint8Array(await blob.arrayBuffer());
    const session=Domolia.beginExport();if(!session)throw Error('Export déjà en cours.');
    for(let i=0;i<bytes.length;i+=32768) {
      const error=Domolia.appendExport(session,btoa(String.fromCharCode(...bytes.subarray(i,i+32768))));
      if(error)throw Error(error);
    }
    Domolia.finishExport(session);
  } else {
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Domolia-dossier.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
}

