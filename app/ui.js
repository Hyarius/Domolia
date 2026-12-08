import {uid,assert,validateBook,newRun,forkRun,project,lastAnchor,clone,string} from './domain.js';
import {openStore} from './storage.js';
import {defaults,roles,baseUrl,setKey,transport} from './provider.js';
import {Operation,workshop,play,aside,changedRun} from './engine.js';
import {illustrate} from './art.js';
import {dossier,saveZip} from './export.js';
import {examples} from './seeds.js';
import * as v from './views.js';

const $=s=>document.querySelector(s),page=$('#page'),modal=$('#modal'),activity=$('#activity');
let store,config,books=[],runs=[],drafts=[],currentBook,currentRun,editing,active,dialogState={},renderEpoch=0;
const route=()=>decodeURIComponent(location.hash.slice(1) || 'home').split('/');
const nav=async path=>{if(location.hash==='#'+path)await render();else location.hash=path;};
function notice(message){const n=$('#notice');n.textContent=message;n.hidden=false;}
function show(html,state={}){dialogState=state;$('#modalBody').innerHTML=html;if(!modal.open)modal.showModal();}
function close(){if(modal.open)modal.close();}
const mediaMap=async ids=>new Map(await Promise.all([...new Set(ids)].map(async id=>[id,(await store.get('media',id))?.data])));
async function render(){
  const epoch=++renderEpoch;
  [books,runs,drafts]=await Promise.all(['books','runs','drafts'].map(s=>store.all(s)));
  const [name,id]=route();
  currentBook=books.find(b=>b.id===id);currentRun=runs.find(r=>r.id===id);
  let html;
  if(name==='book' && currentBook)html=v.book(currentBook,runs,drafts);
  else if(name==='read' && currentRun)html=v.reader(currentRun,await mediaMap(currentRun.images.map(i=>i.media)));
  else if(name==='memory' && currentRun)html=v.memory(currentRun);
  else if(name==='aside' && currentRun)html=v.asides(currentRun);
  else if(name==='settings')html=v.settings(config);
  else if(name==='diagnostics')html=v.diagnostics(await store.all('ops'),await store.all('calls'),currentRun);
  else {
    books.sort((a,b)=>(b.updated || 0)-(a.updated || 0) || a.id.localeCompare(b.id));
    const covers=[...books.map(b=>b.data),...runs.map(r=>r.canon)].map(b=>b.cover).filter(s=>s?.startsWith('media:')).map(s=>s.slice(6));
    html=v.home(books,runs,await mediaMap(covers))+drafts.filter(d=>!d.base && !d.applied).map(d=>v.button('draft','Relire le nouveau livre',d.id)).join('');
  }
  if(epoch!==renderEpoch)return;
  page.innerHTML=html;document.title=(page.querySelector('h1')?.textContent || 'Lecture')+' · Domolia';
  if(name==='read' && currentRun?.turns.length)page.querySelector('.compose')?.scrollIntoView({block:'end'});
}
const stageLabels={turn:'Tour narratif',variant:'Reprise du passage',book:'Atelier du Livre',art:'Illustration',aside:'Coulisses',catalog:'Catalogue'};
async function execute(kind,scope,input,work){
  assert(!active,'Une opération est déjà en cours.');
  close();$('#notice').hidden=true;
  const op=new Operation(store,config,kind,scope,input,o=>{
    activity.hidden=false;
    activity.innerHTML='<div class="bar between progress"><span>'+v.esc(stageLabels[kind] || kind)+' · '+v.esc(o.detail)+'</span>'+v.button('cancel','Interrompre')+'</div>'+(o.preview?'<div class="previewText"><small>Brouillon en cours de rédaction</small><p>'+v.esc(o.preview.slice(-260))+'</p></div>':'');
  });
  active=op;
  try{return await work(op);}finally{active=null;activity.hidden=true;}
}
async function preview(d){
  const b=books.find(b=>b.id===d.base);show(v.draftView(d,b?.data),{draft:d});
}
async function playTurn(run,action){
  const n=await execute('turn',run.id,{action,rev:run.rev},op=>play(op,run,action));
  await nav('read/'+n.id);
}
async function generateBook(b,idea){
  const d=await execute('book',b?.id || null,{idea,rev:b?.rev ?? null},op=>workshop(op,b,idea));
  await render();await preview(d);
}
async function makeImage(run,turn,feedback){
  const n=await execute('art',run.id,{turn,feedback,rev:run.rev},op=>illustrate(op,run,turn,feedback));
  await nav('read/'+n.id);
}
async function askAside(run,question){
  const n=await execute('aside',run.id,{question,rev:run.rev},op=>aside(op,run,question));await nav('aside/'+n.id);
}
async function makeVariant(run,index,action,edited){
  const fork=forkRun(run,index);
  const n=await execute('variant',run.id,{index,action,edited,rev:run.rev},op=>play(op,fork,action,{edited,fork:true}));
  await nav('read/'+n.id);
}
async function editMemory(run,fact,value,deleted=false) {
  assert(deleted || string(value),'Correction vide.');
  assert(project(run).history.some(f=>f.id===fact),'Fait absent.');
  const next=changedRun({...run,edits:[...run.edits,{id:uid(),anchor:lastAnchor(run),fact,value,deleted,time:Date.now()}]},run.rev);
  await store.write([next]);close();await render();
}
async function handle(action,id){
  const r=currentRun;
  switch(action){
    case 'addActor':$('#castForms').insertAdjacentHTML('beforeend',v.characterForm({id:'pnj-'+uid().slice(0,8)}));break;
    case 'cancel':active?.abort.abort();break;
    case 'newBook':case 'editBook':editing=books.find(b=>b.id===id);show(v.editor(editing));break;
    case 'workshop':editing=books.find(b=>b.id===id);show('<h2>Atelier du livre</h2>'+v.form('workshop',v.area('idea','Votre idée ou votre demande de modification','','6'),'Préparer une proposition'));break;
    case 'draft':await preview(drafts.find(d=>d.id===id));break;
    case 'applyDraft':{
      const d=dialogState.draft;assert(d && !d.applied,'Proposition déjà enregistrée.');
      const prior=books.find(b=>b.id===d.base);
      const book={id:d.base || d.id,rev:(d.expected ?? 0)+1,data:validateBook(d.data),operations:[...(prior?.operations || []),...(d.operation?[d.operation]:[])],updated:Date.now()};
      await store.write([{store:'books',value:book,expected:d.expected},{store:'drafts',value:{...d,applied:book.id}}]);close();await nav('book/'+book.id);break;
    }
    case 'start':{const b=books.find(b=>b.id===id);show('<h2>Nouvelle partie</h2>'+v.form('start',v.input('label','Nom de la partie',v.title(b.data)),'Commencer'),{book:b});break;}
    case 'variant':{
      const t=r.turns[Number(id)];show('<h2>Reprendre ce passage</h2><p>La suite originale restera accessible dans sa partie. Cette variante repartira du passage précédent.</p>'+v.form('variant',v.area('action','Initiative du joueur',t.action)+v.area('prose','Passage modifié · laisser vide pour régénérer','','5'),'Créer la variante'),{index:Number(id)});break;
    }
    case 'illustrate':show('<h2>Illustrer le passage</h2>'+v.form('art',v.area('feedback','Précision ou correction visuelle (facultatif)'),'Générer'),{turn:id});break;
    case 'readingSettings':show('<h2>Style de la partie</h2>'+v.form('preferences',v.area('preferences','Préférences narratives',r.preferences)+v.area('art','Direction artistique',r.art ?? r.canon.art),'Enregistrer'));break;
    case 'source':await nav('read/'+r.id);setTimeout(()=>document.getElementById('turn-'+id)?.scrollIntoView(),100);break;
    case 'fix':case 'forget':{
      const f=project(r).history.find(f=>f.id===id);
      show('<h2>'+ (action==='forget'?'Retirer ce souvenir':'Corriger le souvenir')+'</h2>'+v.form('memory',action==='forget'?'<p>'+v.esc(f.value)+'</p>':v.area('value','Valeur corrigée',f.value),action==='forget'?'Retirer':'Appliquer'),{fact:id,deleted:action==='forget'});break;
    }
    case 'suggestion':{const a=r.asides.find(a=>a.id===id);show('<h2>Correction proposée</h2>'+v.form('memory',v.area('value','Valeur proposée',a.correction.value),'Appliquer à la mémoire'),{fact:a.correction.fact});break;}
    case 'provider':show('<h2>Fournisseur compatible</h2>'+v.form('provider',v.input('name','Nom du fournisseur')+v.input('base','URL de base HTTPS'),'Ajouter'));break;
    case 'key':{const p=config.profiles.find(p=>p.id===id);show('<h2>Clé · '+v.esc(p.name)+'</h2><p>'+v.esc(p.base)+'</p>'+v.form('key',v.input('secret','Nouvelle clé API (vide pour effacer)','','password'),'Enregistrer'),{profile:p});break;}
    case 'preset':{
      for(const role of roles){
        page.querySelector('[name=provider-'+role+']').value='router';
        page.querySelector('[name=model-'+role+']').value=role==='image'?'bytedance-seed/seedream-4.5':['narration','author'].includes(role)?'anthropic/claude-sonnet-4.6':'openai/gpt-5.4';
        page.querySelector('[name=format-'+role+']').value='schema';
      }
      page.querySelector('[name=vision]').checked=true;notice('Sélection chargée. Enregistrez les réglages pour l’utiliser.');break;
    }
    case 'catalog':show('<h2>Catalogue des modèles</h2>'+v.form('catalog','<label>Fournisseur<select name="profile">'+v.options(config.profiles.map(p=>[p.id,p.name]),config.profiles[0].id)+'</select></label><label><input type="checkbox" name="images"> Catalogue image OpenRouter</label>','Consulter'));break;
    case 'export':show('<h2>Exporter le dossier</h2>'+v.form('export',[['book','Livre'],['story','Histoire'],['aside','Coulisses'],['memory','Mémoire et sources'],['images','Images, références et prompts'],['calls','Échanges IA bruts, erreurs et opérations']].map(([k,label])=>'<label><input type="checkbox" name="'+k+'" '+(k==='calls'?'':'checked')+'> '+v.esc(label)+'</label>').join('')+'<p><small>Les échanges bruts incluent le contexte transmis, y compris les secrets narratifs et les images envoyées au fournisseur.</small></p>','Créer le ZIP'));break;
    case 'call':show('<h2>Échange IA</h2>'+v.pre(await store.get('calls',id)));break;
    case 'retry':{
      const o=await store.get('ops',id),i=o.input,b=books.find(b=>b.id===o.scope),s=runs.find(x=>x.id===o.scope);
      if(o.kind==='book'){assert((b?.rev ?? null)===i.rev,'Le Livre a été modifié. Ouvrez un nouvel atelier.');await generateBook(b,i.idea);break;}
      assert(s && s.rev===i.rev,'La partie a évolué. Relancez depuis le passage voulu.');
      if(o.kind==='turn')await playTurn(s,i.action);
      if(o.kind==='variant')await makeVariant(s,i.index,i.action,i.edited);
      if(o.kind==='art')await makeImage(s,i.turn,i.feedback);
      if(o.kind==='aside')await askAside(s,i.question);
      break;
    }
  }
}
async function submit(kind,fd) {
  const get=k=>String(fd.get(k) || '').trim(),r=currentRun;
  switch(kind){
    case 'start':{const n=newRun(dialogState.book,get('label'));await store.put('runs',n,null);close();await nav('read/'+n.id);break;}
    case 'book':{
      const extra=JSON.parse(get('extra') || '{}'),data={...extra,version:2,premise:get('premise'),title:get('title'),art:get('art')};
      const cast=[...document.querySelectorAll('.castcard')].map(card=>{
        const field=n=>card.querySelector('[name='+n+']').value.trim();
        const c={id:field('actorId'),name:field('actorName')};
        for(const [k,n] of Object.entries({identity:'actorIdentity',appearance:'actorAppearance',motives:'actorMotives',voice:'actorVoice'}))if(field(n))c[k]=field(n);
        for(const [k,n] of Object.entries({knowledge:'actorKnowledge',secrets:'actorSecrets'}))if(field(n))c[k]=field(n).split(/\n+/).map(s=>s.trim()).filter(Boolean);
        const refs=JSON.parse(field('actorRefs'));if(refs.length)c.references=refs;return c;
      });
      if(cast.length || editing?.data.cast)data.cast=cast;
      if(editing?.data.cover)data.cover=editing.data.cover;
      const cover=fd.get('coverFile'),portrait=fd.get('portrait');
      if(cover?.size)data.cover='media:'+await store.attach(cover);
      if(portrait?.size){const c=data.cast?.find(c=>c.id===get('portraitId'));assert(c,'Identifiant de personnage introuvable.');c.references=[...(c.references || []),await store.attach(portrait)];}
      const d={id:uid(),data:validateBook(data),base:editing?.id || null,expected:editing?.rev ?? null,summary:'Modifications manuelles'};await store.put('drafts',d);await preview(d);break;
    }
    case 'workshop':await generateBook(editing,get('idea'));break;
    case 'play':await playTurn(r,get('action'));break;
    case 'aside':assert(string(get('question')),'Écrivez votre question.');await askAside(r,get('question'));break;
    case 'variant':await makeVariant(r,dialogState.index,get('action'),get('prose') || null);break;
    case 'art':await makeImage(r,dialogState.turn,get('feedback'));break;
    case 'memory':await editMemory(r,dialogState.fact,get('value'),dialogState.deleted);break;
    case 'preferences':await store.write([changedRun({...r,preferences:get('preferences'),art:get('art')},r.rev)]);close();await render();break;
    case 'provider':{
      const p={id:uid(),name:get('name'),base:baseUrl(get('base')),kind:'compatible'};assert(string(p.name),'Nom requis.');config.profiles.push(p);await saveConfig();break;
    }
    case 'key':setKey(dialogState.profile,get('secret'));close();notice('Clé mise à jour.');break;
    case 'config':{
      for(const role of roles){
        const bulk=get('bulk') && !['image','vision'].includes(role);
        config.routes[role]={model:bulk?get('bulk'):get('model-'+role),profile:bulk?get('bulkProfile'):get('provider-'+role),format:get('format-'+role)};
      }
      config.stream=fd.has('stream');config.vision=fd.has('vision');config.imageStyle=get('imageStyle');await saveConfig();notice('Réglages enregistrés.');break;
    }
    case 'catalog':{
      const p=config.profiles.find(p=>p.id===get('profile')),imgs=fd.has('images');assert(!imgs || p.kind==='router','Le catalogue image est disponible sur OpenRouter.');
      const list=await execute('catalog',p.id,{},op=>op.run(async()=>({result:await op.exchange('catalog',p,imgs?'/images/models':'/models',null,r=>JSON.parse(r.raw).data.map(m=>({model:m.id,inputs:m.architecture?.input_modalities,outputs:m.architecture?.output_modalities,parameters:m.supported_parameters,context:m.context_length}))) })));
      show('<h2>Capacités annoncées</h2>'+v.pre(list));break;
    }
    case 'export':{const sections=[...fd.keys()];assert(sections.length,'Sélectionnez une rubrique.');const zip=await dossier(store,r,sections);await saveZip(zip);close();break;}
  }
}
async function saveConfig(){await store.put('settings',{id:'ai',value:config});close();await render();}
document.addEventListener('click',async e=>{
  if(e.target.closest('#notice')){$('#notice').hidden=true;return;}
  const b=e.target.closest('button');
  if(!b)return;
  if(b.dataset.act==='removeActor'){b.closest('.castcard').remove();return;}
  try{
    if(b.dataset.nav){close();await nav(b.dataset.nav);}
    else if(b.dataset.act)await handle(b.dataset.act,b.dataset.id);
  }catch(e){notice(e.message);}
});
document.addEventListener('submit',async e=>{
  const id=e.target.dataset.form;if(!id)return;e.preventDefault();
  const button=e.submitter; if(button?.disabled)return;
  const data=new FormData(e.target);if(button)button.disabled=true;
  try{await submit(id,data);}catch(e){notice(e.message);}finally{if(button)button.disabled=false;}
});
window.addEventListener('hashchange',()=>{close();scrollTo(0,0);render().catch(e=>notice(e.message));});
window.domoliaBack=()=>{if(modal.open){close();return true;}const [p,id]=route();if(p==='home')return false;nav(['memory','aside','diagnostics'].includes(p)&&id?'read/'+id:'home');return true;};
async function init(){
  store=await openStore();await store.recover();
  if(!await store.get('settings','initialized')){
    await store.write([...examples.map(b=>({store:'books',value:b,expected:null})),{store:'settings',value:{id:'initialized',version:2}}]);
  }
  config=(await store.get('settings','ai'))?.value || defaults();
  await render();
}
init().catch(e=>notice(e.message));

