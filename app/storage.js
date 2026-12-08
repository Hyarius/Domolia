import {assert,uid} from './domain.js';
const stores = ['books','runs','ops','calls','media','settings','drafts'];
const request = r => new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
export async function openStore(name='domolia-editions') {
  const opening = indexedDB.open(name,2);
  opening.onupgradeneeded = () => {
    for (const s of stores) if (!opening.result.objectStoreNames.contains(s)) opening.result.createObjectStore(s,{keyPath:'id'});
  };
  const db = await request(opening);
  const get = (s,id) => request(db.transaction(s).objectStore(s).get(id));
  const all = s => request(db.transaction(s).objectStore(s).getAll());
  function write(items) {
    return new Promise((resolve,reject)=>{
      const tx = db.transaction([...new Set(items.map(x=>x.store))],'readwrite');
      let conflict;
      tx.oncomplete=resolve; tx.onabort=()=>reject(conflict || tx.error || Error('Écriture interrompue.'));
      for (const {store:s,value,expected} of items) {
        const os = tx.objectStore(s);
        if (expected === undefined) {os.put(value);continue;}
        const r = os.get(value.id);
        r.onsuccess=()=>{
          if ((r.result?.rev ?? null) !== expected) {
            conflict = Error('Cette version a changé. Rechargez avant de réessayer.');
            tx.abort();
          } else os.put(value);
        };
      }
    });
  }
  const put = (store,value,expected) => write([{store,value,expected}]);
  async function recover() {
    const pending = (await all('ops')).filter(o=>!['done','failed','interrupted'].includes(o.state));
    for (const o of pending) await put('ops',{...o,state:'interrupted',error:'Application fermée avant la validation.',ended:Date.now()});
  }
  async function saveBook(data,id=uid(),expected=null) {
    const value={id,rev:(expected ?? 0)+1,updated:Date.now(),data};
    await put('books',value,expected);return value;
  }
  async function attach(file) {
    assert(['image/jpeg','image/webp','image/png'].includes(file.type),'Image JPEG, PNG ou WebP requise.');
    const data = await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(r.error);r.readAsDataURL(file);});
    await checkImage(data);
    const id=uid();await put('media',{id,data});return id;
  }
  return {get,all,write,put,recover,saveBook,attach,close:()=>db.close()};
}
export async function checkImage(data) {
  assert(typeof data === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(data),'Image binaire attendue.');
  const image = new Image();image.src=data;
  await image.decode();
  assert(image.naturalWidth>0 && image.naturalHeight>0,'Image illisible.');
}

