import test from 'node:test'
import assert from 'node:assert/strict'
import { compose, styles } from '../app/art.js'
import { illustrationPlan } from '../app/story.js'
import { endpoint, scrub } from '../app/traces.js'
import { example, templates, inspect } from '../app/requests.js'
import { initial, validate } from '../app/library.js'

test('NovelAI payload keeps the shared style prompt and maps model, negative prompt and size', () => {
  const data = { shot: 'Wide shot.', prompt: 'A blue ticket on the platform.', details: 'Alma — Green eyes' }
  const plan = compose(data, 'nai-diffusion-5-full', false, { preset: 'watercolor', details: 'Ombres indigo' },
    { provider: 'novelai', negative: 'lowres, text' })
  assert.equal(plan.payload.model, 'nai-diffusion-5-full')
  assert.equal(plan.payload.negative, 'lowres, text')
  assert.equal(plan.payload.width, 1024)
  assert.equal(plan.payload.height, 1024)
  assert.equal(plan.payload.steps, 28)
  assert.equal(plan.payload.scale, 5)
  assert.equal(plan.payload.sampler, 'k_euler_ancestral')
  assert.equal(plan.payload.response_format, undefined)
  assert.match(plan.payload.prompt, /watercolor/i)
  assert.match(plan.payload.prompt, /Ombres indigo/)
  assert.match(plan.payload.prompt, /General audience, fully clothed/)
  assert.match(plan.payload.prompt, /A blue ticket on the platform/)
  assert.equal(plan.reference.details, 'Alma — Green eyes')
  const open = compose(data, 'chroma', false)
  assert.equal(open.payload.model, 'chroma')
  assert.equal(open.payload.response_format, 'b64_json')
  assert.equal(open.payload.negative, undefined)
  const overflow = compose({ prompt: 'x'.repeat(1600) }, 'nai-diffusion-5-full', false, { preset: 'ink', details: '' }, { provider: 'novelai' })
  assert.equal(overflow.payload, null)
})

test('art direction and manual plans can target NovelAI with options', () => {
  const plan = illustrationPlan(
    JSON.stringify({ shot: 'Low angle.', prompt: 'A passenger waits.', continuity: 'Blue ticket.' }),
    'nai-diffusion-4-5-full', false, undefined, undefined, undefined,
    { provider: 'novelai', negative: 'blurry' })
  assert.equal(plan.payload.model, 'nai-diffusion-4-5-full')
  assert.equal(plan.payload.negative, 'blurry')
  assert.match(plan.payload.prompt, /Low angle\. A passenger waits\./)
})

test('NovelAI requests use the dedicated endpoint and are previewable offline', () => {
  const endpointInfo = endpoint('novelaiImage')
  assert.equal(endpointInfo.base, 'https://image.novelai.net')
  assert.equal(endpointInfo.path, '/ai/generate-image')
  assert.equal(endpointInfo.method, 'POST')
  assert.ok(templates.novelai)
  const db = { ...initial(), models: { ...initial().models, novelai: 'nai-diffusion-4-5-curated' }, novelai: { negative: 'watermark' } }
  const { op, body } = example('novelai', db)
  assert.equal(op, 'novelaiImage')
  assert.equal(body.model, 'nai-diffusion-4-5-curated')
  assert.equal(body.negative, 'watermark')
  assert.equal(body.width, 1024)
  const html = inspect(op, body)
  assert.match(html, /image\.novelai\.net/)
  assert.match(html, /\/ai\/generate-image/)
  assert.match(html, /Bearer \[masqué\]/)
  assert.ok(!scrub('Bearer pst-secret-token').includes('pst-secret-token'))
})

test('image provider settings validate, default safely and accept legacy saves', () => {
  const fresh = initial()
  assert.equal(fresh.imageProvider, 'openuncensored')
  assert.equal(fresh.models.novelai, 'nai-diffusion-5-full')
  assert.equal(fresh.novelai.negative, '')
  assert.doesNotThrow(() => validate({ ...fresh, imageProvider: 'novelai', novelai: { negative: 'lowres' } }))
  const legacy = { ...fresh }
  delete legacy.imageProvider
  delete legacy.novelai
  delete legacy.models.novelai
  assert.doesNotThrow(() => validate(legacy))
  assert.throws(() => validate({ ...fresh, imageProvider: 'other' }))
  assert.throws(() => validate({ ...fresh, novelai: { negative: 'x'.repeat(501) } }))
  assert.throws(() => validate({ ...fresh, models: { ...fresh.models, novelai: 'invalid id' } }))
})
