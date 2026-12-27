#!/usr/bin/env node
// Build public update metadata from the APK that was actually produced.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const [apkArg = 'build/Domolia.apk', outArg = 'build/Domolia-update.json'] = process.argv.slice(2)
const apkPath = path.resolve(apkArg)
if (!fs.existsSync(apkPath)) {
  console.error(`Missing APK: ${apkPath}`)
  process.exit(1)
}

function findAapt2() {
  const root = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || ''
  if (!root) return null
  const direct = path.join(root, 'build-tools', '35.0.0', 'aapt2')
  if (fs.existsSync(direct)) return direct
  const tools = path.join(root, 'build-tools')
  if (!fs.existsSync(tools)) return null
  const versions = fs.readdirSync(tools).sort((a, b) =>
    b.localeCompare(a, undefined, { numeric: true }))
  for (const version of versions) {
    const candidate = path.join(tools, version, 'aapt2')
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

const aapt2 = findAapt2()
let packageName = 'fr.domolia.story'
let versionCode = Number(process.env.VERSION_CODE || NaN)
let versionName = process.env.VERSION_NAME || (Number.isFinite(versionCode) ? `0.1.${versionCode}` : '')
if (aapt2) {
  const badging = execFileSync(aapt2, ['dump', 'badging', apkPath], { encoding: 'utf8' })
  const match = badging.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']*)'/m)
  if (!match) {
    console.error('Cannot read package metadata from APK')
    process.exit(1)
  }
  packageName = match[1]
  versionCode = Number(match[2])
  versionName = match[3]
}
if (packageName !== 'fr.domolia.story' || !Number.isInteger(versionCode) || versionCode < 1 || !versionName) {
  console.error(`Invalid APK metadata: ${packageName} ${versionCode} ${versionName}`)
  process.exit(1)
}
if (process.env.VERSION_CODE && Number(process.env.VERSION_CODE) !== versionCode) {
  console.error(`APK versionCode ${versionCode} does not match VERSION_CODE ${process.env.VERSION_CODE}`)
  process.exit(1)
}

const bytes = fs.readFileSync(apkPath)
const sha256 = createHash('sha256').update(bytes).digest('hex')
const metadata = {
  versionName,
  versionCode,
  channel: process.env.UPDATE_CHANNEL || 'dev-latest',
  applicationId: packageName,
  apkName: process.env.UPDATE_APK_NAME || 'Domolia.apk',
  sha256,
  size: bytes.length
}
const outPath = path.resolve(outArg)
fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, JSON.stringify(metadata, null, 2) + '\n')
console.log(JSON.stringify(metadata, null, 2))
