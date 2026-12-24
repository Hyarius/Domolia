// Only for generated replies. Imports and backups must still pass their strict parsers.
// Accept a single complete JSON object, never a fragment from a truncated array.
export function replyObject(raw, code='format') {
  if (typeof raw !== 'string' || raw.length > 1048576) throw new Error(code)
  const source = raw.trim().replace(/^<think>[\s\S]*?<\/think>/i,'').trim()
  const start = source.search(/[{\[]/)
  if (start < 0 || source[start] !== '{' || start > 512 || /<think>/i.test(source.slice(0,start))) throw new Error(code)
  const end = source.lastIndexOf('}')
  if (end < start || /[\[\]{}]/.test(source.slice(end+1))) throw new Error(code)
  const body = source.slice(start,end+1)
  try { return JSON.parse(body) } catch { /* Try only unambiguous formatting repairs. */ }
  let quoted=false, escaped=false, clean=''
  for (let i=0;i<body.length;i++) {
    const ch=body[i]
    if (escaped) { escaped=false; clean+=ch; continue }
    if (quoted && ch==='\\') escaped=true
    if (ch==='"') quoted=!quoted
    if (quoted && (ch==='\n' || ch==='\r' || ch==='\t')) {
      clean+=JSON.stringify(ch).slice(1,-1)
      continue
    }
    if (!quoted && ch===',') {
      let next=i+1
      while (next<body.length && /\s/.test(body[next])) next++
      if (body[next]==='}' || body[next]===']') continue
    }
    clean+=ch
  }
  try { return JSON.parse(clean) } catch { throw new Error(code) }
}
