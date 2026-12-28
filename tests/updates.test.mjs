import test from 'node:test'
import assert from 'node:assert/strict'
import { createUpdater } from '../app/updates.js'

const flush = () => new Promise(resolve => setImmediate(resolve))
const candidate = { versionCode: 42, versionName: '0.1.42', size: 1000, sha256: 'a'.repeat(64), apkName: 'Domolia.apk' }

function harness(options = {}) {
  const calls = []
  const phases = []
  let checkImpl = options.check ?? (async () => ({ channel: 'dev-latest', current: { versionCode: 41, versionName: '0.1.41' }, latest: candidate, available: true }))
  let installImpl = options.install ?? (async () => ({ status: 'installed' }))
  let downloadImpl = options.download ?? (async (body, signal, onTrace) => {
    onTrace?.({ stage: 'download', received: 400, total: 1000 })
    onTrace?.({ stage: 'download', received: 1000, total: 1000 })
    return { versionCode: body.versionCode }
  })
  const api = async (op, body, signal, onTrace) => {
    calls.push({ op, body, signal })
    if (op === 'version') return { packageName: 'fr.domolia.story', versionCode: 41, versionName: '0.1.41', channel: 'dev-latest' }
    if (op === 'updateCheck') return checkImpl()
    if (op === 'updateDownload') return downloadImpl(body, signal, onTrace)
    if (op === 'updateInstall') return installImpl(body, signal)
    throw new Error('unexpected ' + op)
  }
  const updater = createUpdater(api, state => phases.push({ phase: state.phase, progress: state.progress && { ...state.progress }, error: state.error }))
  return { updater, calls, phases, setCheck: fn => { checkImpl = fn }, setInstall: fn => { installImpl = fn }, setDownload: fn => { downloadImpl = fn } }
}

test('initializes the installed version, checks releases and installs with progress', async () => {
  const { updater, calls, phases } = harness()
  await updater.init()
  assert.deepEqual(updater.state.current, { versionCode: 41, versionName: '0.1.41', packageName: 'fr.domolia.story' })
  await updater.check()
  assert.equal(updater.state.phase, 'available')
  assert.equal(updater.state.latest.versionCode, 42)
  await updater.apply()
  assert.equal(updater.state.phase, 'installed')
  assert.deepEqual(calls.map(call => call.op), ['version', 'updateCheck', 'updateDownload', 'updateInstall'])
  assert.ok(calls[2].signal instanceof AbortSignal)
  assert.ok(phases.some(entry => entry.phase === 'downloading' && entry.progress?.received === 400))
  assert.ok(phases.some(entry => entry.phase === 'downloading' && entry.progress?.received === 1000))
  assert.ok(phases.some(entry => entry.phase === 'installing'))
})

test('reports up-to-date states and update errors without leaving a stale candidate', async () => {
  const { updater, setCheck } = harness()
  await updater.init()
  setCheck(async () => ({ current: { versionCode: 41, versionName: '0.1.41' }, latest: candidate, available: false }))
  await updater.check()
  assert.equal(updater.state.phase, 'upToDate')
  setCheck(async () => { throw new Error('updateNetwork') })
  await updater.check()
  assert.equal(updater.state.phase, 'error')
  assert.equal(updater.state.error, 'updateNetwork')
  assert.equal(updater.state.latest, null)
})

test('cancelling a download returns to cancelled without calling the installer', async () => {
  const { updater, calls, setDownload } = harness()
  await updater.init()
  await updater.check()
  setDownload((body, signal, onTrace) => new Promise((resolve, reject) => {
    onTrace?.({ stage: 'download', received: 250, total: 1000 })
    signal.addEventListener('abort', () => reject(new Error('cancel')), { once: true })
  }))
  const running = updater.apply()
  await flush()
  assert.equal(updater.state.phase, 'downloading')
  assert.equal(updater.state.progress.received, 250)
  updater.cancel()
  await running
  assert.equal(updater.state.phase, 'cancelled')
  assert.ok(!calls.some(call => call.op === 'updateInstall'))
})

test('an installation failure keeps the candidate for an explicit retry', async () => {
  const { updater, phases, setInstall } = harness()
  await updater.init()
  await updater.check()
  setInstall(async () => { throw new Error('updatePermission') })
  await updater.apply()
  assert.equal(updater.state.phase, 'error')
  assert.equal(updater.state.error, 'updatePermission')
  assert.equal(updater.state.latest.versionCode, 42)
  setInstall(async () => ({ status: 'cancelled' }))
  await updater.apply()
  assert.equal(updater.state.phase, 'cancelled')
  assert.ok(phases.filter(entry => entry.phase === 'installing').length === 2)
})

test('busy updates ignore duplicate checks', async () => {
  let checks = 0
  let release
  const pending = new Promise(resolve => { release = resolve })
  const { updater, calls } = harness({ check: () => { checks++; return pending } })
  await updater.init()
  const first = updater.check()
  await flush()
  assert.equal(updater.state.phase, 'checking')
  await updater.check()
  assert.equal(checks, 1)
  release({ current: { versionCode: 41, versionName: '0.1.41' }, latest: null, available: false })
  await first
  assert.equal(updater.state.phase, 'upToDate')
  assert.deepEqual(calls.map(call => call.op), ['version', 'updateCheck'])
})
