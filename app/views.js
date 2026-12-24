import { defaultArt, styles } from './art.js'
import { e, button, control, icon, nav, slider, field, bubbles, heading } from './parts.js'
import { rhythms, models, inputModes, replyIndex } from './story.js'

function row(spec, action, detail, extra='') {
  return `<article class="entry"><button class="select" data-act="${action}">
    <span><b>${e(spec.title)}</b><small>${e(detail)}${spec.adult?' · 18+':''}</small></span></button>
    ${extra||control(action,'right','Ouvrir','plain')}</article>`
}
const bookRow = t => row(t,'info:'+t.id,t.genre||'Livre personnel',control('edit:'+t.id,'edit','Modifier','plain'))
function welcome() {
  return `<div class="welcome stack">
    <div><span class="over">Pour commencer</span><h2>Ta première histoire</h2>
      <p>Décris ce que tu veux vivre. L’IA prépare le décor et les personnages. Tu joues le premier rôle.</p></div>
    ${button('generate','Générer un livre','sparkle')}
    ${button('create','Écrire mon scénario','edit','secondary')}
    ${button('importBook','Importer un livre JSON','upload','text')}
    </div>`
}
export function home(db) {
  const runs=[...db.runs].sort((a,b)=>b.updated-a.updated)
  const latest=runs[0]
  const current=latest?.scenes.at(-1)
  const line=current?.lines.at(-1)
  const empty=!latest&&!db.templates.length
  return `<header class="brand"><h1>${icon('logo')}Domolia</h1>${empty?control('settings','key','Connexion à OpenUncensored','plain'):button('create','Créer','plus','outline')}</header>
   <div class="scroll"><div class="pad stack home">
    ${empty?welcome():''}
    ${latest ? `<section class="resume stack">
      <div class="row"><span class="over">Scène ${latest.scenes.length}</span>${control('manage:'+latest.id,'more','Options de l’histoire','plain')}</div>
      <h2>${e(latest.spec.title)}</h2><p>${e(line?.text||current.title)}</p>
      ${button('run:'+latest.id,'Reprendre','arrow')}</section>`:''}
    ${runs.length>1 ? `<section><h2>Autres histoires</h2>
      ${runs.slice(1).map(r=>row(r.spec,'run:'+r.id,'Scène '+r.scenes.length+' · '+r.scenes.at(-1).title,
        control('manage:'+r.id,'more','Options de l’histoire','plain'))).join('')}</section>`:''}
    ${db.templates.length ? `<section><div class="row"><h2>Mes livres</h2>${button('library','Voir tout','','text')}</div>
      ${db.templates.slice(0,3).map(bookRow).join('')}</section>`:''}
    ${empty?'':button('generate','Générer un livre','sparkle',latest?'secondary':'primary')}
   </div></div>${nav('home')}`
}

export function library(db) {
  return `<header class="brand"><h1>Livres</h1>${button('create','Créer','plus','outline')}</header>
    <div class="scroll"><div class="pad library stack">
    <div class="booktools">${button('generate','Générer un livre','sparkle')}${control('importBook','upload','Importer un livre JSON','secondary')}</div>
    ${db.templates.length ? `<section><h2>Mes livres</h2>${db.templates.map(bookRow).join('')}</section>`
      : `<p>Tu n’as encore aucun livre. Génère un scénario à partir d’une idée, écris le tien ou importe un fichier JSON.</p>`}
    </div></div>${nav('library')}`
}
export function info(t) {
  return `${heading('Livre','back',control('remove:'+t.id,'trash','Supprimer','plain'))}
    <div class="scroll"><article class="pad stack details">
    <div><span class="over">${e(t.genre || 'Livre')}${t.adult?' · 18+':''}</span><h1>${e(t.title)}</h1></div>
    <p class="synopsis">${e(t.premise)}</p>
    ${button('start:'+t.id,'Commencer l’histoire','book')}
    ${button('edit:'+t.id,'Modifier le livre','edit','secondary')}
    ${t.brief?`<section><h3>Mon idée de départ</h3><p>${e(t.brief)}</p>
      ${button('variant','Repartir de mon idée','retry','text')}</section>`:''}
    ${t.hero?`<section><h3>Mon personnage</h3><p>${e(t.hero)}</p></section>`:''}
    ${t.people?.length?`<section><h3>Personnages</h3><p>${t.people.map(p=>e(p.name)).join(' · ')}</p></section>`:''}
    <section><h3>Rythme de départ</h3><p>${rhythms[t.pace][0]}</p></section>
    ${button('exportBook','Exporter le livre en JSON','download','text')}
    ${t.brief?'<p class="hint">Le fichier contient aussi ton idée de départ.</p>':''}</article></div>`
}
const fallback = {
  text:['deepseek-v4.1-flash-1214-uncensored','kimi-k3.1-pro-uncensored','glm-5.3-flash-uncensored',
    'qwen4-35b-a3b-uncensored','muse-glimmer-1.5-30b-uncensored','inkling-2-small-uncensored'],
  image:['z-image-turbo','qwen-image','qwen-image-3-uncensored','hidream-o1-dev','juggernaut-xl','wai-illustrious','noobai-xl']
}
export function modelOptions(key, value, ids=fallback[key]) {
  const values = new Set([models[key], ...ids, value])
  return [...values].filter(Boolean).map(id=>
    `<option value="${e(id)}" ${id===value?'selected':''}>${e(id)}</option>`).join('') +
    `<option value="" ${value?'':'selected'}>Autre identifiant…</option>`
}
function picker(key, label, value, ids) {
  return `<div><label class="field"><span>${label}</span>
    <select id="${key}" data-model>${modelOptions(key,value,ids)}</select></label>
    <div hidden>${field(key+'Id','Identifiant personnalisé','',120,0,models[key])}</div></div>`
}
export function settings(db, saved, status, back, catalog={}) {
  const art=db.art ?? defaultArt
  return `${back?heading('Réglages'):'<header class="brand"><h1>Réglages</h1></header>'}
  <div class="scroll"><div class="pad stack settings">
    <section class="panel stack">
      <div class="row"><h2>OpenUncensored</h2>${icon('key')}</div>
      <div id="status" role="status" class="${status.good?'positive':''}">${e(status.text || (saved?'Clé enregistrée sur ce téléphone':'Aucune clé enregistrée'))}</div>
      ${saved ? button('check','Vérifier la connexion','retry')+`<div class="row">${button('key','Remplacer la clé','','text')+button('clear','Effacer','','text danger')}</div>`
      :button('key','Saisir ma clé API','key')}
      <p class="hint">Clé chiffrée sur cet appareil. La vérification consulte ton solde. Les scènes et les consignes utiles sont envoyées à OpenUncensored lors des générations payantes.</p>
    </section>
    ${button('logs','Journal IA','list','secondary')}
    ${button('requests','Requêtes IA','pages','secondary')}
    <details class="panel"><summary>Modèles d’IA</summary><form id="models" class="stack">
      ${picker('text','Narration et résumés',db.models.text,catalog.text)}
      ${picker('image','Illustrations',db.models.image,catalog.image)}
      <div><p class="hint" id="catalog" role="status">${catalog.text && catalog.image?'Catalogues chargés.':'Sélection locale. '+(saved?'':'Connecte ta clé pour actualiser les listes.')}</p>
      ${saved?button('catalog','Actualiser les listes','retry','text'):''}</div>
      <button type="submit" class="secondary">Enregistrer les modèles</button>
      ${button('defaults','Rétablir les modèles par défaut','','text')}</form></details>
    <section class="panel stack"><h3>Style visuel</h3>
      <form class="stack" id="art">
        <label class="field"><span>Style des illustrations</span><select id="preset">
        ${Object.entries(styles).map(([id,[label]])=>`<option value="${id}" ${art.preset===id?'selected':''}>${label}</option>`).join('')}
        </select></label>
        ${field('details','Précisions visuelles',art.details,320,3,'Ex. Contours fins, tons bleu nuit, reflets cuivrés, ombres douces…')}
        <p class="hint">Les précisions complètent le style choisi. Sélectionne « Style libre » pour décrire entièrement le tien. Ce réglage s’applique aux prochaines images de toutes tes histoires.</p>
        <button type="submit" class="secondary">Enregistrer le style</button>
        ${button('resetArt','Rétablir le style par défaut','','text')}
      </form></section>
    <section class="stack"><h2>Sur cet appareil</h2>
      <p class="hint">Histoires, scénarios et images restent ici. L’archive contient tes récits en clair, sans ta clé API. Garde-la en lieu sûr avant de désinstaller une version de test.</p>
      ${button('export','Exporter ma bibliothèque','download','secondary')}
      ${button('import','Importer une sauvegarde','upload','secondary')}
    </section>
    </div></div>${back?'':nav('settings')}`
}
export const inputHints={auto:'Parler ou agir…',speech:'Tes paroles exactes…',action:'Décris ton geste…'}
export function chat(run, index, draft, working, error, saved, mode='auto') {
  const s = run.scenes[index]
  const history = index < replyIndex(run)
  const empty = !s.lines.length
  const busy = working ? `<div class="work monitor"><span class="spinner"></span><button type="button" data-act="liveLog"><b>${e(working)} · Journal IA</b><small data-live-trace>Préparation…</small></button>${control('stop','close','Annuler la demande','plain')}</div>` : ''
  const warning = error ? `<div class="problem" role="alert">${e(error)}${control('dismiss','close','Fermer','plain')}</div>`:''
  const composer = `<form id="composer">
    <div class="modes" role="group" aria-label="Interprétation du message">
      ${Object.entries(inputModes).map(([id,label])=>`<button type="button" data-act="mode:${id}" aria-pressed="${id===mode}">${label}</button>`).join('')}
    </div>
    <div class="compose">
    <textarea id="draft" rows="1" maxlength="2400" aria-label="Ma réponse" placeholder="${inputHints[mode]}">${e(draft)}</textarea>
    <button class="sendButton" type="submit" aria-label="${draft.trim()?'Envoyer':'Continuer'}">${draft.trim()?icon('send'):'Continuer '+icon('next')}</button>
  </div></form>`
  return `<header class="reader">${control('home','back','Retour aux histoires','plain')}
    <button class="readerTitle" data-act="journal"><b>${e(run.spec.title)}</b><small>Scène ${index+1} · ${rhythms[run.pace][0]}</small></button>
    ${control('logs','list','Journal IA','plain')+control('journal','book','Scènes et mémoire','plain')+control('rhythm','pace','Régler le rythme','plain')}</header>
    <div class="scroll" id="thread"><div class="thread">
      <button data-act="journal" class="sceneTitle">${e(s.title)}</button>
      ${bubbles(s)}
      ${empty && !working ? `<p class="lead">${e(index ? s.memory.summary : run.spec.premise)}</p>`:''}
      ${!empty && !working && !history && index===0 && s.lines.length<=3 ? '<p class="gesture">Appui long sur une bulle pour voir la fiche ou illustrer la scène.</p>':''}
    </div></div><footer>${warning}${busy || (history ? button('scene:'+(index+1),'Scène suivante','arrow') :
      !saved ? button('connect','Connecter OpenUncensored','key') :
      (run.pending ? '<p class="hint">Scène longue · Un résumé payant précédera le prochain envoi. Options dans « Scènes et mémoire ».</p>' : '')+composer)}</footer>`
}

export function journal(run, index, saved=false) {
  const current = run.scenes[index]
  const m = current.memory
  return `<div class="stack"><h2>Scènes</h2>
    ${button('reframe','Recadrer l’histoire','edit','secondary')}
    <p class="hint">${run.spec.adult?'Fiction adulte · 18+':'Tout public'} · Ajuste ton idée, ton rôle et les consignes pour la suite.</p>
    <div class="sceneList">${run.scenes.map((s,i) =>
      `<button data-act="scene:${i}" class="${i===index?'here':''}"><span>${i+1}</span>${e(s.title)}${icon('right')}</button>`).join('')}</div>
    ${index===run.scenes.length-1 && current.lines.length && saved ?
      (run.pending ? button('skipSummary','Continuer sans résumé','arrow','secondary') :
        button('endScene','Terminer la scène','next','secondary')) : ''}
    <h2>Mémoire en début de scène</h2>
    <p class="memory">${e(m.summary||run.spec.premise)}</p>
    ${run.spec.hero?`<section><h3>Mon personnage</h3><p>${e(run.spec.hero)}</p></section>`:''}
    ${run.spec.cast || run.spec.people?.length || m.cast.length || run.profiles.length ? `<section><h3>Personnages</h3>
      ${(run.spec.people||[]).map(c=>`<p><b>${e(c.name)}</b> · ${e(c.appearance)}</p>`).join('')}
      ${run.spec.cast?`<p>${e(run.spec.cast)}</p>`:''}
      ${m.cast.map(c=>`<p><b>${e(c.name)}</b> · ${e(c.appearance)} ${e(c.state)}</p>`).join('')}</section>`:''}
    ${run.profiles.length?`<section><h3>Mes fiches prioritaires</h3>${run.profiles.map(c=>`<p><b>${e(c.name)}</b> · ${e([c.appearance,c.personality,c.history,c.voice].filter(Boolean).join(' · '))}</p>`).join('')}</section>`:''}
    ${m.threads.length?`<section><h3>Fils à suivre</h3>${m.threads.map(t=>`<p>${e(t)}</p>`).join('')}</section>`:''}
    ${field('notes','Faits à toujours retenir',run.notes,1800,3,'Ces précisions accompagneront chaque nouveau tour.')}
    ${button('pin','Enregistrer les faits','check')}
  </div>`
}
export const rhythmPanel = value => `<div class="stack"><h2>Place du narrateur</h2>${slider(value)}
  <p class="hint">À tous les rythmes, tu gardes la main sur les choix et les répliques de ton personnage.</p>
  ${button('pace','Appliquer le rythme','check')}</div>`
