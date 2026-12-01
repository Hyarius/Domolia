const {chromium}=require('playwright');
const http=require('node:http'), fs=require('node:fs/promises'), path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../app');
const server=http.createServer(async(req,res)=>{
  try{
    const rel=new URL(req.url,'http://local').pathname.slice(1) || 'index.html';
    const file=path.resolve(root,rel);if(!file.startsWith(root+'/'))throw Error();
    const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp'};
    res.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream'});res.end(await fs.readFile(file));
  }catch{res.end();}
});
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 let browser;
 try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});
  page.setDefaultTimeout(7500);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const base='http://127.0.0.1:'+server.address().port;
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const heading=name=>page.getByRole('heading',{name,exact:true}).first().waitFor();
  const requests=[];
  await page.route('https://openrouter.ai/api/v1/**',async route=>{
    const url=route.request().url(),body=route.request().postDataJSON();requests.push({url,body});
    if(url.endsWith('/images/models'))return route.fulfill({json:{data:[{id:'painter',supported_parameters:{input_references:{min:0,max:2}}}]}});
    if(url.endsWith('/images'))return route.fulfill({json:{data:[{b64_json:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0c0AAAAASUVORK5CYII='}]}});
    const sys=body.messages[0].content,input=body.messages[1].content;
    let value;
    if(sys.includes('metteuse en scène'))value={present:['alma'],discoveries:[],direction:'Alma répond au guichet.',stakes:'Le départ.'};
    else if(sys.includes('prochain passage'))value='— À midi, dit Alma.';
    else if(sys.includes('Tu relis'))value={issues:[],facts:[{kind:'state',key:'levee',value:'Midi',owner:'world',witnesses:['alma'],evidence:'p1'}]};
    else if(sys.includes('éditeur de la partie'))value={answer:'Le passage établit midi.',correction:null};
    else if(sys.includes('Conçois une image'))value={subjects:[{id:'alma',expression:'calme',pose:'debout',action:'trie',clothing:'ciré',position:'à gauche'}],objects:['lettre'],setting:'guichet',light:'jour',framing:'plan moyen',composition:'Alma au guichet'};
    else if(sys.includes('Tu édites'))value={intent:'Modifier le titre',sections:['title'],constraints:[]};
    else if(sys.includes('Propose un changement'))value={summary:'Nouveau titre',changes:{title:'Le retour'}};
    else if(sys.includes('Relis le Livre'))value={issues:[]};
    else throw Error('Appel non prévu '+sys);
    const content=typeof value==='string'?value:JSON.stringify(value);
    await route.fulfill({status:200,contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{index:0,delta:{content},finish_reason:'stop'}],usage:{total_tokens:14}})+'\n\ndata: [DONE]\n\n'});
  });
  await page.goto(base);await heading('Bibliothèque');
  if(process.env.DOMOLIA_SCREENSHOTS){await fs.mkdir(process.env.DOMOLIA_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.DOMOLIA_SCREENSHOTS,'bibliotheque.png')});}
  await click('Paramètres IA');await page.getByLabel('Modèle commun aux rôles texte').fill('reader');
  await page.getByText('Illustration · à choisir',{exact:true}).click();await page.locator('[name=model-image]').fill('painter');
  await click('Enregistrer les réglages');await page.locator('#notice').click();
  await click('Accueil Domolia');await click('Ouvrir le livre');await click('Commencer une partie');await click('Commencer');
  await page.getByRole('textbox',{name:'Votre initiative'}).fill('À quelle heure ?');await click('Jouer');await page.getByText('— À midi, dit Alma.',{exact:true}).waitFor();
  const readHash=new URL(page.url()).hash;
  await click('Mémoire');await heading('Midi');await click('Corriger');await page.getByLabel('Valeur corrigée').fill('Midi précis');await click('Appliquer');await heading('Midi précis');
  await click('‹ Lecture');await click('Coulisses');await page.getByLabel('Question au narrateur').fill('Pourquoi midi ?');await click('Demander');await page.getByText('Le passage établit midi.').waitFor();
  await click('‹ Lecture');await click('Illustrer');await click('Générer');await page.locator('.art').waitFor();
  assert.equal(requests.find(x=>x.url.endsWith('/images')).body.input_references.length,1);
  if(process.env.DOMOLIA_SCREENSHOTS)await page.screenshot({path:path.join(process.env.DOMOLIA_SCREENSHOTS,'lecture.png')});
  await click('Exporter');const download=page.waitForEvent('download');await click('Créer le ZIP');const exported=await download;await exported.saveAs(path.join(process.env.TMPDIR || '/tmp','domolia-browser-export.zip'));
  await click('Reprendre / modifier');await page.getByLabel('Initiative du joueur').fill('Et demain ?');await click('Créer la variante');await heading('La dernière levée · variante');assert.notEqual(new URL(page.url()).hash,readHash);
  await page.goto(base+'/'+readHash);await page.reload();await page.getByText('À quelle heure ?',{exact:true}).waitFor();
  await click('‹ La dernière levée');await click('Atelier IA');await page.getByLabel('Votre idée ou votre demande').fill('Renomme le livre Le retour.');await click('Préparer une proposition');await heading('Relire les changements');await click('Enregistrer ce livre');await heading('Le retour');
  await page.goto(base+'/'+readHash);await heading('La dernière levée');
  const dbChecks=await page.evaluate(async()=>{
    const {openStore}=await import('./storage.js');
    const req=indexedDB.open('migration-test',1);await new Promise(ok=>{req.onupgradeneeded=()=>req.result.createObjectStore('books',{keyPath:'id'});req.onsuccess=()=>{req.result.close();ok();};});
    const s=await openStore('migration-test');
    await s.put('ops',{id:'op',state:'running'});await s.recover();
    await s.put('books',{id:'b',rev:1},null);
    let rejected=false;try{await s.write([{store:'books',value:{id:'b',rev:2},expected:0},{store:'media',value:{id:'bad'}}]);}catch{rejected=true;}
    return [rejected,(await s.get('books','b')).rev,!!await s.get('media','bad'),(await s.get('ops','op')).state];
  });
  assert.deepEqual(dbChecks,[true,1,false,'interrupted']);assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log('Mobile: création, jeu, mémoire, coulisses, références, image, ZIP, variante, atelier, redémarrage, migration et atomicité validés.');
 }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
