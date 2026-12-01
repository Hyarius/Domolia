export const version = 2;
export const uid = () => crypto.randomUUID();
export const clone = value => structuredClone(value);
export const assert = (ok, message) => { if (!ok) throw new Error(message); };
export const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const string = x => typeof x === 'string' && x.trim().length > 0;
export const strings = x => Array.isArray(x) && x.every(string);
export const bookFields = ['title','premise','cover','lore','rules','cast','places','groups','relations','history','threads','secrets','openings','voice','art'];
export const castFields = ['id','name','identity','appearance','voice','motives','knowledge','secrets','references'];
const lists = ['rules','places','groups','relations','history','threads','secrets','openings'];
export function validateBook(b) {
  assert(object(b) && b.version === version && string(b.premise), 'Une prémisse et le format Livre V2 sont nécessaires.');
  assert(Object.keys(b).every(k => ['version',...bookFields].includes(k)), 'Champ de Livre inconnu.');
  for (const k of ['title','lore','voice','art','cover']) assert(b[k] === undefined || typeof b[k] === 'string', 'Texte attendu pour ' + k);
  for (const k of lists) assert(b[k] === undefined || strings(b[k]), 'Liste de textes attendue pour ' + k);
  assert(b.cover === undefined || !b.cover || /^(media:[\w-]+|covers\/[\w-]+\.webp)$/.test(b.cover), 'Couverture locale attendue.');
  const ids = new Set();
  assert(b.cast === undefined || Array.isArray(b.cast), 'Distribution invalide.');
  for (const c of b.cast || []) {
    assert(object(c) && string(c.name) && string(c.id) && /^[a-zA-Z0-9_-]+$/.test(c.id) && !ids.has(c.id), 'Identité absente ou identifiant de personnage dupliqué.');
    ids.add(c.id);
    assert(Object.keys(c).every(k => castFields.includes(k)), 'Champ de personnage inconnu.');
    for (const k of ['identity','appearance','voice','motives']) assert(c[k] === undefined || typeof c[k] === 'string', 'Fiche invalide : ' + k);
    for (const k of ['knowledge','secrets','references']) assert(c[k] === undefined || strings(c[k]), 'Liste attendue : ' + k);
  }
  return b;
}
export function propose(base, changes) {
  assert(object(changes) && Object.keys(changes).every(k => bookFields.includes(k)), 'Modification de Livre inconnue.');
  const b = clone(base || {version});
  for (const [k,v] of Object.entries(changes)) {
    if (v === null) delete b[k]; else b[k] = clone(v);
  }
  return validateBook(b);
}
export function newRun(book, label) {
  return {id:uid(), rev:0, bookId:book.id, bookRev:book.rev, bookOperations:[...(book.operations || [])], canon:clone(validateBook(book.data)), label:label || book.data.title || 'Ma partie', turns:[], edits:[], asides:[], images:[], created:Date.now(), updated:Date.now(), preferences:''};
}
export function forkRun(run, index) {
  assert(Number.isInteger(index) && index >= 0 && index <= run.turns.length, 'Passage introuvable.');
  const r = clone(run);
  r.id = uid(); r.rev = 0; r.label += ' · variante'; r.parent = {id:run.id, index};
  r.turns = r.turns.slice(0,index);
  const keys = new Set(r.turns.map(t=>t.id));
  r.edits = r.edits.filter(e=>keys.has(e.anchor) || e.anchor === null);
  r.images = r.images.filter(i=>keys.has(i.turn));
  r.asides = r.asides.filter(a=>keys.has(a.anchor) || a.anchor === null);
  r.created = r.updated = Date.now();
  return r;
}
export const kinds = ['event','state','relationship','belief','hypothesis','intent','promise','thread','appearance'];
export function validateFacts(facts, action, prose, cast) {
  assert(Array.isArray(facts), 'Le relevé des faits est absent.');
  const actors = new Set(['player',...cast]);
  for (const f of facts) {
    assert(object(f) && kinds.includes(f.kind) && string(f.key) && string(f.value), 'Fait non typé ou incomplet.');
    assert(f.owner === 'world' || actors.has(f.owner), 'Détenteur de mémoire inconnu.');
    assert(!['belief','hypothesis','intent'].includes(f.kind) || f.owner !== 'world', 'Une perspective individuelle est nécessaire.');
    assert(strings(f.witnesses) && f.witnesses.every(w=>actors.has(w)), 'Témoin inconnu.');
    const evidence = f.source === 'action' ? action : f.source === 'prose' ? prose : '';
    assert(string(f.quote) && evidence.includes(f.quote), 'Citation de provenance introuvable : ' + f.quote);
  }
  return facts;
}
export function project(run) {
  const active = new Map(), history = [];
  const edits = new Map(run.edits.map(e=>[e.fact,e]));
  for (const t of run.turns) for (const original of t.facts) {
    const e = edits.get(original.id);
    if (e?.deleted) continue;
    const f = {...original, value:e?.value ?? original.value, turn:t.id, corrected:!!e};
    const slot = JSON.stringify([f.owner,f.kind,f.key]);
    const old = active.get(slot);
    if (old && old.value !== f.value) f.supersedes = old.id;
    active.set(slot,f); history.push(f);
  }
  return {current:[...active.values()],history};
}
const words = s => new Set(s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
export function recall(run, query, limit=6) {
  const q = words(query);
  return run.turns.slice(0,-4).map((t,index)=>{
    const vocab = words([t.action,t.prose,...t.facts.map(f=>f.key)].join(' '));
    const score = [...q].reduce((n,k)=>n+Number(vocab.has(k)),0);
    return {t,index,score};
  }).filter(x=>x.score).sort((a,b)=>b.score-a.score || b.index-a.index).slice(0,limit).map(x=>({id:x.t.id,action:x.t.action,prose:x.t.prose}));
}
export function people(run) {
  const result = new Map((run.canon.cast || []).map(c=>[c.id,c]));
  for (const t of run.turns) for (const c of t.discoveries || []) if (!result.has(c.id)) result.set(c.id,c);
  return [...result.values()];
}
export function sceneContext(run, action) {
  const current = project(run).current;
  return {canon:run.canon,people:people(run),current,recall:recall(run,action),recent:run.turns.slice(-4).map(({id,action,prose,present})=>({id,action,prose,present})),preferences:run.preferences,action};
}
export function perspective(run,actor) {
  const c = people(run).find(x=>x.id === actor);
  assert(c,'Personnage absent du registre.');
  const known = new Map();
  for (const f of project(run).history) {
    if (f.owner === actor || f.witnesses.includes(actor)) known.set(JSON.stringify([f.owner,f.kind,f.key]),f);
  }
  return {...c, facts:[...known.values()]};
}
export const lastAnchor = r => r.turns.at(-1)?.id || null;

