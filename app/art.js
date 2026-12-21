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

export function compose(data, model, adult, art) {
  const style = visualStyle(art)
  const shot = typeof data.shot === 'string' && data.shot.length <= 200 ? data.shot.trim() : ''
  const identities = validIdentities(data.identities) ? data.identities.map(({name,look})=>({name,look})) : []
  if (typeof data.prompt !== 'string' || !data.prompt.trim() || data.prompt.length > 1250) throw new Error('format')
  const safety = adult ? 'Consenting fictional adults 18+ only. No photorealistic nudity.' : 'General audience, fully clothed.'
  const prefix = [style, safety, 'One square frame, no text or watermark.', shot].filter(Boolean).join(' ')
  // The prompt already binds each visible person's traits to their position and action.
  // Keep the entire chosen style and the focal action even on providers limited to 1500 characters.
  const prompt = [...(prefix+' '+data.prompt.trim())].slice(0,1500).join('')
  return {payload:{model, n:1, size:'1024x1024', response_format:'b64_json', prompt}, reference:{shot,identities}}
}
