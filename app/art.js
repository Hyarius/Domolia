import { t } from './i18n.js'

// Device-wide settings are separate from portable books and playthroughs.
const stylePrompts = {
  ink: 'Graphic novel, expressive ink contours, broad gouache shadows, subtle paper grain',
  watercolor: 'Transparent watercolor washes, lost edges, luminous paper whites, delicate pencil detail',
  anime: 'Hand-drawn anime frame, crisp linework, cel shading, layered painted backgrounds',
  hentai: 'Hentai anime illustration, voluptuous expressive anatomy, glossy highlights, rich detailed shading, vivid faces and eyes, bold linework',
  manga: 'Monochrome manga, varied brush lines, deep blacks, fine screentones, white highlights',
  painting: 'Digital oil painting, textured brushwork, atmospheric perspective, sculpted light',
  cinema: 'Cinematic film still, natural proportions, motivated lighting, fine 35mm grain',
  custom: ''
}
export const styles = {}
for (const [id, prompt] of Object.entries(stylePrompts)) {
  const entry = [null, prompt]
  Object.defineProperty(entry, 0, { enumerable: true, get: () => t(`style.${id}`) })
  styles[id] = entry
}
export const defaultArt = {preset:'ink', details:''}
export const validArt = art => !!art && typeof art.preset === 'string' && Object.hasOwn(styles,art.preset) &&
  typeof art.details === 'string' && art.details.length <= 320 && (art.preset !== 'custom' || !!art.details.trim())
export function visualStyle(art=defaultArt) {
  if (!validArt(art)) throw new Error('style')
  return [styles[art.preset][1], art.details.trim()].filter(Boolean).join('. ')
}

const clean=value=>typeof value==='string'?value.trim():''
const key=value=>clean(value).normalize('NFC').toLocaleLowerCase('fr')

// A look describes stable physical traits. Drop garment and undress clauses so an
// earlier picture's outfit can never overwrite the focus line's current clothing.
const outfitClause = /\b(?:dressed|undressed|undressing|clothed|unclothed|naked|nude|topless|bottomless|shirtless|pantless|braless|nudity|nu|nue|nus|nues|wearing\s+nothing|nothing\s+(?:under|underneath|below)|rien\s+dessous|sans\s+rien|clothing|clothes|outfit|costume|uniform|attire|coat|jacket|blazer|cardigan|sweater|jumper|hoodie|sweatshirt|shirt|blouse|t-?shirt|dress|gown|skirt|kilt|suit|tuxedo|trousers|pants|jeans|shorts|leggings|tights|stockings|socks|shoes|boots|heels|sandals|sneakers|slippers|underwear|lingerie|bra|panties|knickers|briefs|boxers|thong|corset|negligee|pyjamas|pajamas|robe|bathrobe|apron|poncho|cape|cloak|scarf|gloves|hat|cap|helmet|belt|swimwear|swimsuit|bikini|porter|portant|porte\s+(?:un|une|des|le|la|les|son|sa|ses)|vêtu|vêtue|habillé|habillée|déshabillé|déshabillée|nudité|vêtements?|tenue|manteau|veste|blouson|gilet|pull|sweat|chemise|blouse|débardeur|jupe|tailleur|pantalon|collants?|chaussettes|chaussures|bottes|talons|sandales|baskets|pantoufles|soutien-gorge|culotte|slip|nuisette|pyjama|peignoir|tablier|écharpe|gants|chapeau|casquette|ceinture|cravate|maillot|lingerie)\b/i
export function stableTraits(value) {
  return clean(value).split(/\s*[,;\n]\s*/).filter(part => part && !outfitClause.test(part)).join(', ')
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
        const traits = stableTraits(look)
        if (!traits) continue
        const id = key(name)
        identities.delete(id)
        identities.set(id, {name, traits})
      }
    }
    if (scene === selected) break
  }
  return {earlierReferences:[...identities.values()].slice(-24), avoidFraming:shots.slice(-4)}
}

export const validIdentities = list => Array.isArray(list) && list.length <= 4 && list.every(p =>
  typeof p?.name === 'string' && p.name.trim() && p.name.length <= 60 &&
  typeof p?.look === 'string' && p.look.trim() && p.look.length <= 160)

const DIRECTOR_PLACEHOLDERS = new Set([
  'name each subject, action, pose, current clothing and setting',
  'visible subject and gesture first, then surroundings and light, under 680 characters'
])
export const placeholderPrompt = value => {
  const text = clean(value).replace(/^<|>$/g, '').trim()
  return DIRECTOR_PLACEHOLDERS.has(text.toLowerCase())
}

export function adultDrawing(adult, art=defaultArt) {
  return adult && ['ink','watercolor','anime','hentai','manga','painting'].includes(art.preset)
}

export const IMAGE_LIMIT=1500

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
    const look=source?.appearance || stableTraits(person.look)
    if (!look || (look.length>=16 && key(data.prompt).includes(key(look)))) continue
    details.push((source?.name || clean(person.name))+' — '+look)
  }
  return details.filter(Boolean).join('\n')
}

function modelPromptPrefix(model) {
  const id=String(model ?? '')
  if (/^pony-diffusion/i.test(id)) return 'score_9, score_8_up, score_7_up, '
  if (/^(?:wai-illustrious|hassaku-xl|noobai-xl)/i.test(id)) return 'masterpiece, best quality, '
  return ''
}

function imagePrefix(adult,art=defaultArt,model='') {
  const safety = !adult ? 'General audience, fully clothed.' : adultDrawing(adult,art)
    ? art.preset==='hentai'
      ? 'Stylized non-photorealistic illustration, explicit uncensored hentai style. Consenting fictional adults 18+ only. Render the established pose, nudity, sexual acts and expressions directly and faithfully; no censor bars, mosaic, invented clothing, covering props, steam, modesty framing or crops hiding the scene.'
      : 'Stylized non-photorealistic illustration. Consenting fictional adults 18+ only. Render the established clothing or nudity faithfully with a sensual, expressive pose; do not censor with invented clothing, props, shadows or crops.'
    : 'Consenting fictional adults 18+ only. No photorealistic nudity.'
  return [modelPromptPrefix(model)+visualStyle(art), safety, 'One square frame, no text or watermark. Scene clothing and pose take priority over habitual outfits.'].join(' ')
}

export function remainingSpace(adult,art) {
  // Reserve room for the longest model-specific trigger prefix.
  return IMAGE_LIMIT-[...imagePrefix(adult,art)].length-33
}

export function compose(data, model, adult, art) {
  const shot=clean(data.shot), description=clean(data.prompt), details=clean(data.details)
  if (!description || placeholderPrompt(description)) throw new Error('format')
  const identities=(Array.isArray(data.identities)?data.identities:[])
    .filter(p=>validIdentities([p])).slice(0,4)
    .map(({name,look})=>({name,look:stableTraits(look)})).filter(p=>p.look)
  const scene=[shot,description].filter(Boolean).join(' ')
  const prompt=[imagePrefix(adult,art,model)+' '+scene,details].filter(Boolean).join('\n')
  const length=[...prompt].length
  const overflow=Math.max(0,length-IMAGE_LIMIT)
  // Preserve the full draft for editing. A shortened payload must never be sent.
  const payload=overflow?null:{model,n:1,size:'1024x1024',response_format:'b64_json',prompt}
  return {payload,reference:{shot,identities,description,details},overflow,length}
}
