import {bookFields,people,project} from './domain.js';
import {roles,roleNames} from './provider.js';
export const esc=v=>String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export const pre=x=>'<pre>'+esc(typeof x==='string'?x:JSON.stringify(x,null,2))+'</pre>';
export const button=(action,label,id='',cls='')=>'<button type="button" class="'+cls+'" data-act="'+action+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
export const nav=(path,label,cls='')=>'<button type="button" class="'+cls+'" data-nav="'+esc(path)+'">'+esc(label)+'</button>';
export const back=(path,label)=>nav(path,'‹ '+label,'crumb');
export const area=(name,label,value='',rows=3)=>'<label>'+esc(label)+'<textarea name="'+name+'" rows="'+rows+'">'+esc(value)+'</textarea></label>';
export const input=(name,label,value='',type='text')=>'<label>'+esc(label)+'<input type="'+type+'" name="'+name+'" value="'+esc(value)+'"></label>';
export const form=(id,body,label)=>'<form data-form="'+id+'">'+body+'<button class="primary">'+esc(label)+'</button></form>';
export const options=(pairs,val)=>pairs.map(([v,n])=>'<option value="'+esc(v)+'"'+(v===val?' selected':'')+'>'+esc(n)+'</option>').join('');
const fieldNames={title:'Titre',premise:'Prémisse',lore:'Lore',rules:'Règles',cast:'Personnages',places:'Lieux',groups:'Organisations',relations:'Relations',history:'Historique',threads:'Intrigues',secrets:'Secrets',openings:'Ouvertures',voice:'Style narratif',art:'Direction artistique',cover:'Couverture'};
export const title=b=>b?.title || 'Livre sans titre';
function cover(b,media) {
  const src=b.cover?.startsWith('media:')?media.get(b.cover.slice(6)):b.cover;
  return src?'<img alt="" src="'+esc(src)+'">':'<div class="typocover" aria-hidden="true">'+esc(title(b)[0])+'</div>';
}
export function home(books,runs,media) {
  const recent=runs.slice().sort((a,b)=>b.updated-a.updated),r=recent[0],featured=r?.canon || books[0]?.data;
  return '<h1>Bibliothèque</h1>'+(featured?'<section class="hero"><div class="copy"><small>'+(r?'Dernière lecture':'Univers à découvrir')+'</small><h2>'+esc(r?.label || title(featured))+'</h2>'+nav(r?'read/'+r.id:'book/'+books[0].id,r?'Reprendre la lecture':'Ouvrir le livre')+'</div><div>'+cover(featured,media)+'</div></section>':'')+'<div class="bar between"><h2>Mes livres</h2>'+button('newBook','Créer un livre','','primary')+'</div><div class="shelf">'+books.map(b=>'<button class="bookrow" data-nav="book/'+esc(b.id)+'"><span class="thumb">'+cover(b.data,media)+'</span><span><strong>'+esc(title(b.data))+'</strong><small>'+esc(b.data.premise)+'</small></span></button>').join('')+'</div>'+(recent.length?'<h2>Mes parties</h2>'+recent.map(r=>nav('read/'+r.id,r.label+' · '+r.turns.length+' passages','runlink')).join(''):'');
}
export function book(b,runs,drafts) {
  return back('home','Bibliothèque')+'<h1>'+esc(title(b.data))+'</h1><p class="literary reading">'+esc(b.data.premise)+'</p><div class="bar">'+button('start','Commencer une partie',b.id,'primary')+button('editBook','Éditer',b.id)+button('workshop','Atelier IA',b.id)+'</div>'+((b.data.cast || []).length?'<h2>Personnages</h2>'+b.data.cast.map(c=>'<div class="panel"><h3>'+esc(c.name)+'</h3>'+esc(c.identity || c.appearance || '')+'</div>').join(''):'')+Object.entries(b.data).filter(([k])=>!['version','cast','title','premise','cover'].includes(k)).map(([k,v])=>'<details><summary>'+esc(fieldNames[k])+'</summary>'+pre(v)+'</details>').join('')+'<h2>Parties</h2>'+runs.filter(r=>r.bookId===b.id).map(r=>nav('read/'+r.id,r.label,'runlink')).join('')+drafts.filter(d=>d.base===b.id && !d.applied).map(d=>button('draft','Relire la proposition',d.id)).join('');
}
export function characterForm(c={}) {
  return '<fieldset class="panel castcard"><legend>Personnage</legend>'+input('actorId','Identifiant stable',c.id)+input('actorName','Nom',c.name)+area('actorIdentity','Identité et personnalité',c.identity)+area('actorAppearance','Apparence durable',c.appearance)+area('actorVoice','Voix et habitudes',c.voice)+area('actorMotives','Motivations',c.motives)+area('actorKnowledge','Connaissances individuelles · une par ligne',(c.knowledge || []).join('\n'))+area('actorSecrets','Secrets · un par ligne',(c.secrets || []).join('\n'))+'<input type="hidden" name="actorRefs" value="'+esc(JSON.stringify(c.references || []))+'">'+button('removeActor','Retirer de la proposition')+'</fieldset>';
}
export function editor(b) {
  const data=b?.data || {version:2,premise:''};
  const rest=Object.fromEntries(Object.entries(data).filter(([k])=>!['version','title','premise','art','cover','cast'].includes(k)));
  return '<h2>'+ (b?'Éditer le livre':'Nouveau livre')+'</h2>'+form('book',input('title','Titre',data.title)+area('premise','Prémisse',data.premise)+area('art','Direction artistique',data.art)+'<label>Couverture<input name="coverFile" type="file" accept="image/png,image/webp,image/jpeg"></label><details><summary>Personnages</summary><div id="castForms">'+(data.cast || []).map(characterForm).join('')+'</div>'+button('addActor','Ajouter un personnage')+'</details><details><summary>Autres sections de l’univers</summary>'+area('extra','Sections du Livre (JSON)',JSON.stringify(rest,null,2),9)+'</details>'+input('portraitId','Identifiant du personnage à illustrer')+'<label>Portrait de référence<input name="portrait" type="file" accept="image/png,image/webp,image/jpeg"></label>','Prévisualiser')+'<p>'+button('workshop','Décrire mon idée à l’IA',b?.id || '')+'</p>';
}
export function draftView(d,prior) {
  const rows=bookFields.filter(k=>JSON.stringify(prior?.[k])!==JSON.stringify(d.data[k]));
  return '<h2>Relire les changements</h2><p>'+esc(d.summary)+'</p>'+rows.map(k=>'<h3>'+esc(fieldNames[k])+'</h3><div class="fieldDiff"><div><small>Avant</small>'+pre(prior?.[k] ?? '—')+'</div><div><small>Proposition</small>'+pre(d.data[k] ?? '—')+'</div></div>').join('')+button('applyDraft','Enregistrer ce livre',d.id,'primary');
}
export function reader(r,media) {
  const cast=people(r);
  return back('book/'+r.bookId,title(r.canon))+'<h1>'+esc(r.label)+'</h1><div class="tools">'+nav('memory/'+r.id,'Mémoire')+nav('aside/'+r.id,'Coulisses')+button('readingSettings','Style de la partie')+nav('diagnostics/'+r.id,'Diagnostic')+button('export','Exporter')+'</div>'+(r.turns.length?'':'<p class="reading">'+esc(r.canon.openings?.[0] || r.canon.premise)+'</p>')+r.turns.map((t,i)=>'<article class="turn" id="turn-'+esc(t.id)+'"><p class="initiative">'+esc(t.action)+'</p><div>'+t.present.map(id=>'<span class="character"><b>•</b> '+esc(cast.find(c=>c.id===id)?.name || id)+'</span>').join('')+'</div><p class="reading">'+esc(t.prose)+'</p>'+r.images.filter(x=>x.turn===t.id).map(x=>'<figure><img class="art" src="'+esc(media.get(x.media))+'" alt="'+esc(x.plan.composition)+'"><figcaption>'+esc(x.verdict.verdict==='accept'?'Illustration relue':x.verdict.verdict==='revise'?'À revoir':'Sans relecture multimodale')+' '+esc(x.verdict.observations.join(' · '))+'</figcaption></figure>').join('')+'<div class="tools">'+button('variant','Reprendre / modifier',String(i))+button('illustrate','Illustrer',t.id)+'</div></article>').join('')+'<form class="compose" data-form="play"><textarea aria-label="Votre initiative" name="action" placeholder="Parler, agir, attendre…" required rows="1"></textarea><button class="primary">Jouer</button></form>';
}
export function memory(r) {
  const {history,current}=project(r),active=new Set(current.map(f=>f.id));
  return back('read/'+r.id,'Lecture')+'<h1>Mémoire</h1>'+(!history.length?'<p>Les faits établis apparaîtront ici avec leur source.</p>':'')+history.slice().reverse().map(f=>'<article class="panel"><small>'+esc(f.kind)+' · '+esc(f.owner)+' · '+(active.has(f.id)?'actuel':'antérieur')+'</small><h3>'+esc(f.value)+'</h3><p>« '+esc(f.quote)+' »</p><p><small>Témoins · '+esc(f.witnesses.join(', ') || 'aucun consigné')+(f.supersedes?' · remplace '+esc(f.supersedes):'')+'</small></p><div class="tools">'+button('source','Voir le passage',f.turn)+button('fix','Corriger',f.id)+button('forget','Retirer',f.id)+'</div></article>').join('');
}
export function asides(r) {
  return back('read/'+r.id,'Lecture')+'<h1>Les coulisses</h1>'+r.asides.map(a=>'<article class="turn"><p class="initiative">'+esc(a.question)+'</p><p class="reading">'+esc(a.answer)+'</p>'+(a.correction?button('suggestion','Examiner la correction',a.id):'')+'</article>').join('')+form('aside',area('question','Question au narrateur'),'Demander');
}
export function settings(c) {
  const providers=c.profiles.map(p=>[p.id,p.name]);
  return back('home','Bibliothèque')+'<h1>Paramètres IA</h1><div class="bar">'+button('provider','Ajouter un fournisseur')+button('catalog','Consulter le catalogue')+button('preset','Charger une sélection OpenRouter')+nav('diagnostics','Activité IA')+'</div>'+c.profiles.map(p=>'<div class="panel bar between"><span>'+esc(p.name)+'<br><small>'+esc(p.base)+'</small></span>'+button('key','Clé API',p.id)+'</div>').join('')+form('config',input('bulk','Modèle commun aux rôles texte (facultatif)')+'<label>Fournisseur du modèle commun<select name="bulkProfile">'+options(providers,providers[0][0])+'</select></label>'+roles.map(r=>'<details><summary>'+esc(roleNames[r])+' · '+esc(c.routes[r].model || 'à choisir')+'</summary><label>Fournisseur<select name="provider-'+r+'">'+options(providers,c.routes[r].profile)+'</select></label>'+input('model-'+r,'Modèle',c.routes[r].model)+'<label>Sortie structurée<select name="format-'+r+'">'+options([['prompt','JSON validé localement'],['json','JSON Object'],['schema','JSON Schema'],['tool','Appel de fonction']],c.routes[r].format)+'</select></label></details>').join('')+'<label><input name="stream" type="checkbox" '+(c.stream?'checked':'')+'> Transport texte en streaming</label><label><input name="vision" type="checkbox" '+(c.vision?'checked':'')+'> Relire les images avec le modèle multimodal</label><label>Prompt image<select name="imageStyle">'+options([['keywords','Groupes séparés par des points-virgules'],['sentence','Descriptions en phrases']],c.imageStyle)+'</select></label>','Enregistrer les réglages');
}
export function diagnostics(ops,calls,r) {
  const related=new Set(r?[...r.turns,...r.images,...r.asides].map(t=>t.operation):[]);
  const list=ops.filter(o=>!r || o.scope===r.id || o.scope===r.bookId || related.has(o.id)).sort((a,b)=>b.started-a.started);
  return back(r?'read/'+r.id:'settings',r?'Lecture':'Paramètres IA')+'<h1>Activité IA</h1>'+(!list.length?'<p>Aucun appel enregistré.</p>':'')+list.map(o=>'<details><summary>'+esc(o.kind)+' · '+esc(o.state)+' · '+esc(new Date(o.started).toLocaleString('fr'))+'</summary>'+pre(o.steps)+(o.error?'<p>'+esc(o.error)+'</p>':'')+(['interrupted','failed'].includes(o.state)?button('retry','Reprendre la demande',o.id):'')+calls.filter(c=>c.operation===o.id).sort((a,b)=>a.started-b.started).map(c=>'<details><summary>'+esc(c.role)+' · '+esc(c.request?.model || c.provider)+' · '+esc(c.duration ?? '…')+' ms</summary>'+button('call','Inspecter l’échange',c.id)+'</details>').join('')+'</details>').join('');
}

