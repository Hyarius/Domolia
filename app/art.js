// Device-wide settings are separate from portable books and playthroughs.
export const styles = {
  ink: ['Roman graphique', 'Graphic novel, expressive ink contours, broad gouache shadows, subtle paper grain'],
  watercolor: ['Aquarelle', 'Transparent watercolor washes, lost edges, luminous paper whites, delicate pencil detail'],
  anime: ['Anime', 'Hand-drawn anime frame, crisp linework, cel shading, layered painted backgrounds'],
  manga: ['Manga noir et blanc', 'Monochrome manga, varied brush lines, deep blacks, fine screentones, white highlights'],
  painting: ['Peinture numérique', 'Digital oil painting, textured brushwork, atmospheric perspective, sculpted light'],
  cinema: ['Cinéma', 'Cinematic film still, natural proportions, motivated lighting, fine 35mm grain'],
  custom: ['Style libre', '']
}
export const defaultArt = {preset:'ink', details:''}
export const validArt = art => !!art && typeof art.preset === 'string' && Object.hasOwn(styles,art.preset) &&
  typeof art.details === 'string' && art.details.length <= 320 && (art.preset !== 'custom' || !!art.details.trim())
export function visualStyle(art=defaultArt) {
  if (!validArt(art)) throw new Error('style')
  return [styles[art.preset][1], art.details.trim()].filter(Boolean).join('. ')
}

// Preserve visual references, never the transcripts or private thoughts of other scenes.
export function references(run, selected, anchor) {
  const identities = new Map()
  const shots = []
  for (const scene of run.scenes) {
    for (const picture of scene.pictures) {
      if (scene === selected && scene.lines.findIndex(l=>l.id===picture.anchor) > anchor) continue
      if (scene === selected && picture.shot) shots.push(picture.shot)
      for (const {name,look} of picture.identities ?? []) {
        const key = name.normalize('NFC').toLocaleLowerCase('fr')
        identities.delete(key)
        identities.set(key, {name,look})
      }
    }
    if (scene === selected) break
  }
  return {identities:[...identities.values()].slice(-12), recentFraming:shots.slice(-2)}
}

export const validIdentities = list => Array.isArray(list) && list.length <= 4 && list.every(p =>
  typeof p?.name === 'string' && p.name.trim() && p.name.length <= 60 &&
  typeof p.look === 'string' && p.look.trim() && p.look.length <= 160)

export function adultDrawing(adult, art=defaultArt) {
  return adult && ['ink','watercolor','anime','manga','painting'].includes(art.preset)
}

export const IMAGE_LIMIT=1500
const clean=value=>typeof value==='string'?value.trim():''
const key=value=>clean(value).normalize('NFC').toLocaleLowerCase('fr')

// Resolve each portrait once. A condensed recap must not overwrite reader-authored traits.
export function portraitsFor(run,scene) {
  const seen=new Set()
  function take(list) {
    const result=[]
    for (const {name,appearance} of list) {
      if (!clean(appearance) || seen.has(key(name))) continue
      seen.add(key(name))
      result.push({name,appearance:clean(appearance)})
    }
    return result
  }
  return {appearanceOverrides:take(run.profiles),portraits:take(run.spec.people || []),appearance:take(scene.memory.cast)}
}

// A profile describes a possible subject, not a reason to put someone in the frame.
// Bind only identities explicitly selected by the director. Never append story prose.
export function directedDetails(data, portraits) {
  const known=new Map(Object.values(portraits).flat().map(p=>[key(p.name),p]))
  const details=[clean(data.continuity)]
  const seen=new Set()
  for (const person of Array.isArray(data.identities)?data.identities:[]) {
    const id=key(person?.name)
    if (!id || id.length>60 || seen.has(id) || seen.size>=4) continue
    seen.add(id)
    const source=known.get(id)
    const look=source?.appearance || clean(person.look)
    if (!look || (look.length>=16 && key(data.prompt).includes(key(look)))) continue
    details.push((source?.name || clean(person.name))+' — '+look)
  }
  return details.filter(Boolean).join('\n')
}

function imagePrefix(adult,art) {
  const safety = !adult ? 'General audience, fully clothed.' : adultDrawing(adult,art)
    ? 'Stylized non-photorealistic illustration. Consenting fictional adults 18+ only. Keep the stated clothing and natural pose.'
    : 'Consenting fictional adults 18+ only. No photorealistic nudity.'
  return [visualStyle(art), safety, 'One square frame, no text or watermark. Scene clothing and pose take priority over habitual outfits.'].join(' ')
}

export function remainingSpace(adult,art) {
  return IMAGE_LIMIT-[...imagePrefix(adult,art)].length-1
}

export function compose(data, model, adult, art) {
  const shot=clean(data.shot), description=clean(data.prompt), details=clean(data.details)
  if (!description) throw new Error('format')
  const identities=(Array.isArray(data.identities)?data.identities:[])
    .filter(p=>validIdentities([p])).slice(0,4).map(({name,look})=>({name,look}))
  const scene=[shot,description].filter(Boolean).join(' ')
  const prompt=[imagePrefix(adult,art)+' '+scene,details].filter(Boolean).join('\n')
  const length=[...prompt].length
  const overflow=Math.max(0,length-IMAGE_LIMIT)
  // Preserve the full draft for editing. A shortened payload must never be sent.
  const payload=overflow?null:{model,n:1,size:'1024x1024',response_format:'b64_json',prompt}
  return {payload,reference:{shot,identities,description,details},overflow,length}
}
