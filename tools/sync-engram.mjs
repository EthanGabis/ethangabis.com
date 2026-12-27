#!/usr/bin/env node
// Copies the Engram demo and monitor from the Engram repository into public/.
// Do not edit public/demo or public/monitor by hand: change them in the Engram repository and run this again.
//
//   node tools/sync-engram.mjs [path to the repository]     (default: ../ethans-engram)
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repo = resolve(process.argv[2] ?? '../ethans-engram')
if (!existsSync(join(repo, 'engram-monitor/brain.html'))) throw new Error(`no Engram repository at ${repo}`)

// The demo is a static page already.
rmSync('public/demo', { recursive: true, force: true })
cpSync(join(repo, 'demo'), 'public/demo', {
  recursive: true,
  filter: f => !/(README\.md|serve\.ts|\.example)$/.test(f),
})

// The monitor normally talks to `engram serve`. Here a shim answers from a baked data pack, and three.js and the brain are local files.
const replace = (s, from, to) => {
  if (!s.match(from)) throw new Error(`the monitor changed: ${from} not found`)
  return s.replace(from, to)
}
for (const page of ['brain.html', 'index.html']) {
  let s = readFileSync(join(repo, 'engram-monitor', page), 'utf8')
  s = replace(s, '<meta charset="utf-8">', '<meta charset="utf-8">\n<script src="static/shim.js"></script>')
  s = replace(
    s,
    /<script type="importmap">[\s\S]*?<\/script>/,
    '<script type="importmap">{ "imports": { "three": "./vendor/three/three.module.js", "three/addons/": "./vendor/three/jsm/" } }</script>',
  )
  if (page === 'brain.html')
    s = replace(s, /const BRAIN_URL = '[^']+'/, "const BRAIN_URL = 'models/brain.glb'")
  writeFileSync(join('public/monitor', page), s)
}
cpSync(join(repo, 'engram-monitor/models'), 'public/monitor/models', { recursive: true })
const credits = readFileSync(join(repo, 'engram-monitor/CREDITS.md'), 'utf8')
writeFileSync(
  'public/monitor/CREDITS.md',
  replace(
    replace(credits, 'loaded from a CDN', '`models/brain.glb`'),
    /\[three\.js\][^\n]*/,
    '[three.js](https://threejs.org) 0.160.0 (MIT) is in `vendor/three`.',
  ),
)
console.log('demo and monitor copied from', repo)
